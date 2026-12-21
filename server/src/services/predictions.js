import mongoose from 'mongoose'
import {Match,MatchCycle,Ball} from '../models/cricket.js'
import {Prediction,buckets} from '../models/Prediction.js'

export function windowFor(match,last,limit){
  // The first attempt starts an over, even when legal count doesn't change.
  const started=last?.cycle===match.cycle && last.innings===match.innings
  const over=started?last.over+1:1
  return over<=limit?{cycle:match.cycle,innings:match.innings,over}:null
}

// Serialize local bursts to avoid a retry storm on the shared match head.
// MongoDB still arbitrates across processes and against the simulator.
const queues=new Map()
export function place(matchId,cycle,userId,pick){
  const tail=queues.get(matchId)??Promise.resolve()
  const result=tail.then(()=>admit(matchId,cycle,userId,pick))
  const done=result.catch(()=>{}).finally(()=>{
    if(queues.get(matchId)===done) queues.delete(matchId)
  })
  queues.set(matchId,done)
  return result
}

async function admit(matchId,cycle,userId,pick){
  return mongoose.connection.transaction(async session=>{
    // Serialize admission against the simulator's head write, including retries.
    const match=await Match.findOneAndUpdate({_id:matchId,cycle},{$inc:{gateVersion:1}},{session}).lean()
    if(!match) return null
    const {oversLimit}=await MatchCycle.findOne({matchId,cycle}).session(session).lean().orFail()
    const last=await Ball.findOne({matchId,seq:match.head}).session(session).lean()
    const open=windowFor(match,last,oversLimit)
    if(open?.innings!==pick.innings || open.over!==pick.over) return null
    const [row]=await Prediction.create([{matchId,cycle,userId,...pick}],{session})
    return row
  },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}})
}

export function points(bucket,runs){
  const actual=runs<=5?0:runs<=10?1:2
  return [10,3,0][Math.abs(buckets.indexOf(bucket)-actual)]
}

export const closesOver=b=>b.endsInnings || (b.legal && b.delivery===6)

export async function settle(ball,session){
  if(!closesOver(ball)) return
  const {matchId,cycle,innings,over,seq}=ball
  const key={matchId,cycle,innings,over}
  const stamp={settledSeq:seq,settledAt:ball.at}
  const [sum]=await Ball.aggregate([{$match:key},{$group:{_id:null,total:{$sum:'$total'}}}]).session(session)
  await Prediction.updateMany({...key,state:'pending'},[{$set:{
    ...stamp,state:'settled',actual:sum.total,
    points:{$switch:{branches:buckets.map(bucket=>({
      case:{$eq:['$bucket',bucket]},then:points(bucket,sum.total)
    }))}}
  }}],{session,updatePipeline:true})
  if(ball.endsInnings) {
    await Prediction.updateMany({...key,state:'pending',over:{$gt:over}},
      {$set:{...stamp,state:'void'}},{session})
  }
}

// The settled ledger is the single source of points, including zero-point fans.
const totals={points:{$sum:'$points'},correct:{$sum:{$cond:[{$eq:['$points',10]},1,0]}},settledCount:{$sum:1}}
const accuracy=r=>r.settledCount?Math.round(100*r.correct/r.settledCount):0
export async function rankings(matchId,cycle){
  const rows=await Prediction.aggregate([
    {$match:{matchId,cycle,state:'settled'}},
    {$group:{_id:'$userId',...totals,version:{$max:'$settledSeq'}}},
    {$sort:{points:-1,_id:1}},
    {$lookup:{from:'users',localField:'_id',foreignField:'_id',as:'fan',pipeline:[{$project:{name:1}}]}},
    {$project:{_id:0,userId:'$_id',points:1,correct:1,settledCount:1,version:1,name:{$first:'$fan.name'}}}
  ]).readConcern('majority')
  let version=0
  const leaderboard=rows.map(({version:v,...r},i)=>{
    version=Math.max(version,v)
    return {...r,accuracy:accuracy(r),rank:i+1}
  })
  return {cycle,version,leaderboard}
}

export async function personal(matchId,userId){
  const [data]=await Prediction.aggregate([
    {$match:{matchId,userId}},{$sort:{_id:-1}},
    {$facet:{
      history:[{$limit:100},{$unset:['userId','matchId']}],
      stats:[{$match:{state:'settled'}},{$group:{_id:null,...totals}},{$unset:'_id'}]
    }}
  ]).readConcern('majority')
  const stats=data.stats[0]??{points:0,correct:0,settledCount:0}
  return {history:data.history,stats:{...stats,accuracy:accuracy(stats)}}
}
