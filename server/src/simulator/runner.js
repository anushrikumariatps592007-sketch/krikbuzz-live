import {randomBytes} from 'node:crypto'
import mongoose from 'mongoose'
import {Match,MatchCycle,Innings,Ball} from '../models/cricket.js'
import {Prediction} from '../models/Prediction.js'
import {settle,windowFor} from '../services/predictions.js'
import {teams,draw,newInnings,score,result,scorecard} from './cricket.js'

const transaction={readConcern:{level:'snapshot'},writeConcern:{w:'majority'}}
const matchId='demo'

async function beginCycle(session,cycle,startSeq,oversLimit) {
  const data={
    matchId,cycle,startSeq,oversLimit,teams,firstBat:teams[(cycle-1)%2].id,
    status:'live',seed:randomBytes(24).toString('hex')
  }
  await MatchCycle.create([data],{session})
  await Innings.create([newInnings(data,1)],{session})
}

export async function initialize(oversLimit=20) {
  cachedCycle=undefined
  await Promise.all([Match,MatchCycle,Innings,Ball,Prediction].map(model=>model.init()))
  try {
    await mongoose.connection.transaction(async session=>{
      const existing=await Match.findById(matchId).session(session).lean()
      const latest=await Ball.findOne({matchId}).sort({seq:-1}).session(session).lean()
      if((existing?.head??0)!==(latest?.seq??0)) throw Error('Delivery log and head disagree')
      if(existing) return
      await Match.create([{_id:matchId,cycle:1,innings:1,head:0,dueAt:new Date(0)}],{session})
      await beginCycle(session,1,1,oversLimit)
    },transaction)
  } catch(error) {
    // A second process can lose the initial unique-key race.
    if(error.code!==11000 || !await Match.exists({_id:matchId})) throw error
  }
}

// The due-time write is a one-delivery lock. Mongo retries conflicting
// transactions and checks eligibility again against the latest committed head.
let cachedCycle
export async function advance(intervalMs=2200,onCommit) {
  const saved=await mongoose.connection.transaction(async session=>{
    const match=await Match.findOneAndUpdate(
      {_id:matchId,$expr:{$lte:['$dueAt','$$NOW']}},
      [{$set:{head:{$add:['$head',1]},lastBallAt:'$$NOW',dueAt:{$add:['$$NOW',intervalMs]}}}],
      {session,returnDocument:'after',updatePipeline:true}
    ).lean()
    if(!match) return null
    const scope={matchId,cycle:match.cycle}
    const key={...scope,innings:match.innings}
    // Only immutable cycle inputs are used. Read through on manual steps, rollover or restart.
    const cycle=intervalMs>0&&cachedCycle?.cycle===match.cycle?cachedCycle:
      await MatchCycle.findOne(scope).select('+seed').session(session).lean().orFail()
    cachedCycle=cycle
    const current=await Innings.findOne(key).select('-_id').session(session).lean().orFail()
    const outcome=draw(cycle.seed,match.head,current.freeHit)
    const {ball,state}=score(current,outcome,match.head,match.lastBallAt)
    await Ball.create([ball],{session})
    await settle(ball,session)
    await Innings.updateOne(key,{$set:state},{session,runValidators:true}).orFail()
    if(ball.endsCycle) {
      await MatchCycle.updateOne(scope,{$set:{
        endSeq:match.head,result:result(state),status:'complete'
      }},{session}).orFail()
      await beginCycle(session,match.cycle+1,match.head+1,cycle.oversLimit)
      await Match.updateOne({_id:matchId},{$set:{cycle:match.cycle+1,innings:1}},{session})
    } else if(ball.endsInnings) {
      await Innings.create([newInnings(cycle,2,state.runs+1)],{session})
      await Match.updateOne({_id:matchId},{$set:{innings:2}},{session})
    }
    return {ball,state,open:ball.endsInnings?null:windowFor(match,ball,cycle.oversLimit)}
  },transaction)
  if(!saved) return null
  const committedAt=process.hrtime.bigint()
  onCommit?.({...saved.ball,open:saved.open,card:scorecard(saved.state)},committedAt)
  return saved.ball
}

// Keep local delays independent of skew between the Mongo and application clocks.
// The persisted Mongo dueAt remains authoritative, including for early wakeups.
export function tickDelay(elapsedMs){
  return Math.max(50,Math.min(2200,2200-elapsedMs))
}

export async function startSimulator(onCommit) {
  cachedCycle=undefined
  await initialize()
  let timer,stopped=false,pending,scheduled=performance.now(),lastCommit
  const wake=()=>{
    if(!pending) pending=advance(2200,onCommit).finally(()=>{pending=null})
    return pending
  }
  async function tick() {
    const began=performance.now()
    const drift=began-scheduled
    let delay=25
    try {
      const ball=await wake()
      const elapsed=performance.now()-began
      if(ball){
        const now=performance.now()
        if(lastCommit&&now-lastCommit>2800)console.warn('Late delivery',{seq:ball.seq,gapMs:now-lastCommit,drift,elapsed,db:mongoose.connection.readyState})
        lastCommit=now
        delay=tickDelay(elapsed)
      }
      if(elapsed>750) console.warn('Slow simulator transaction (ms)',Math.round(elapsed))
    } catch(error) {
      delay=250
      console.error('Simulator tick failed, retrying',error.name,error.code)
    }
    scheduled=performance.now()+delay
    if(!stopped) timer=setTimeout(tick,delay)
  }
  await tick()
  return {
    wake,
    async stop() {
      stopped=true
      clearTimeout(timer)
      await pending?.catch(()=>{})
    }
  }
}
