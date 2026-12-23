import mongoose from 'mongoose'
import {randomUUID} from 'node:crypto'
import {commentaryAvailable} from './ai.js'
import {Ball,Match,MatchCycle} from '../models/cricket.js'

const schema=new mongoose.Schema({
  matchId:String,cycle:Number,seq:Number,at:Date,state:String,attempts:Number,
  due:Date,lease:String,fallback:String,text:String,model:String,readyAt:Date
},{versionKey:false})
schema.index({matchId:1,seq:1},{unique:true})
schema.index({matchId:1,state:1,due:1})
export const Commentary=mongoose.model('Commentary',schema)
const Budget=mongoose.model('CommentaryBudget',new mongoose.Schema({_id:String,used:Number}))

export function fact(b){
  const {matchId,cycle,innings,seq,over,delivery,striker,bowler,bat,total,extraType,dismissal}=b
  const outcome=dismissal?'out '+dismissal:extraType==='wide'?'a wide':
    extraType==='noBall'?'a no-ball plus '+bat+' off the bat':
    ['a dot ball','a single','two runs','three runs','four runs',null,'six runs'][bat]
  return {matchId,cycle,innings,seq,over,delivery,striker,bowler,bat,total,extraType,dismissal,outcome}
}

// Validate complete generated sentences against permitted cricket clauses.
// No partial acceptance, direction, inferred technique or unsupported numbers.
export function grounded(f,text){
  if(typeof text!=='string'||text.length>240)return false
  const {bowler:b,striker:s,outcome:o}=f
  return [b+' to '+s+', '+o,b+' to '+s+' — '+o,
    s+' faces '+b+' — '+o,o[0].toUpperCase()+o.slice(1)+' as '+s+' faces '+b]
    .some(line=>text===line+'.'||text===line+'!')
}
export const prompt='Write one concise cricket commentary sentence for each row. Vary phrasing. Only use these forms with exact names and outcome, ending in . or ! : Bowler to Striker, outcome. OR Bowler to Striker — outcome. OR Striker faces Bowler — outcome. OR Outcome as Striker faces Bowler. Capitalize outcome only at sentence start. Preserve seq. No other facts.'
export const output={type:'ARRAY',items:{type:'OBJECT',required:['seq','text'],properties:{seq:{type:'INTEGER'},text:{type:'STRING'}}}}
export const publicLine=({matchId,cycle,seq,state,text,readyAt,fallback})=>({matchId,cycle,seq,state,text,readyAt,fallback})

// One writer per match in this process. Each lease is fenced on completion.
export async function work(matchId,config,publish=()=>{}){
  const m=await Match.findById(matchId).lean()
  if(!m)return
  const last=await Commentary.findOne({matchId}).sort({seq:-1}).lean()
  const since=last?.seq??((await MatchCycle.findOne({matchId,cycle:m.cycle}).lean()).startSeq-1)
  if(m.head>since){
    const rows=await Ball.find({matchId,seq:{$gt:since,$lte:m.head}}).sort({seq:1}).limit(500).lean()
    if(rows.length)await Commentary.bulkWrite(rows.map(({cycle,seq,at,...ball})=>({updateOne:{
      filter:{matchId,seq},update:{$setOnInsert:{cycle,at,fallback:ball.bowler+' to '+ball.striker+': '+fact(ball).outcome+'.',state:'pending',attempts:0,due:new Date(0)}},upsert:true
    }})))
  }
  // Retain factual history but retire work outside the newest three batches.
  const expired={matchId,seq:{$lte:m.head-96},state:{$in:['pending','working','delayed']}}
  const stale=await Commentary.find({...expired,cycle:m.cycle}).lean()
  await Commentary.updateMany(expired,{$set:{state:'unavailable'},$unset:{lease:1}})
  for(const row of stale)publish(matchId,publicLine({...row,state:'unavailable'}))
  const due={matchId,state:{$in:['pending','working','delayed']},due:{$lte:new Date()}}
  const size=config.batchSize??32
  const rows=await Commentary.find(due).sort({seq:1}).limit(size).lean()
  if(!rows.length)return
  if(!commentaryAvailable())return
  const urgent=rows.some(r=>r.attempts>0)
  const wait=urgent?Math.min(config.fillMs??0,15000):config.fillMs??0
  if(rows.length<size && Date.now()-Number(rows[0].at)<wait)return
  const day=new Date().toISOString().slice(0,10)
  const capacity=Number(config.commentaryLimit??200)
  await Budget.updateOne({_id:day},{$setOnInsert:{used:0}},{upsert:true})
  if(!await Budget.findOneAndUpdate({_id:day,used:{$lt:capacity}},{$inc:{used:1}})){
    await Commentary.updateMany(due,{$set:{state:'delayed',due:new Date(Date.parse(day)+86400000)}})
    for(const row of rows)publish(matchId,publicLine({...row,state:'delayed'}))
    return
  }
  const lease=randomUUID()
  await Commentary.updateMany({...due,_id:{$in:rows.map(r=>r._id)}},
    {$set:{lease,state:'working',due:new Date(Date.now()+60000)},$inc:{attempts:1}})
  const jobs=await Commentary.find({matchId,lease}).lean()
  if(!jobs.length)return
  const balls=await Ball.find({matchId,seq:{$in:jobs.map(j=>j.seq)}}).sort({seq:1}).lean()
  const facts=balls.map(fact)
  let result
  try{result=await config.generate('commentary','Rows are [seq,Bowler,Striker,outcome]. '+prompt,facts,output)}catch{result=[]}
  for(const j of jobs){
    const f=facts.find(x=>x.seq===j.seq&&x.cycle===j.cycle)
    const candidates=Array.isArray(result)?result.filter(x=>x?.seq===j.seq):[]
    const text=candidates[0]?.text
    const update=f&&candidates.length===1&&grounded(f,text)?
      {state:'ready',text,readyAt:new Date(),model:config.model}:
      {state:j.attempts>=3?'unavailable':'delayed',due:new Date(Date.now()+15000*2**(j.attempts-1))}
    const row=await Commentary.findOneAndUpdate({_id:j._id,lease},{$set:update,$unset:{lease:1}},{returnDocument:'after'})
    if(row)publish(matchId,publicLine(row))
  }
}

export async function startCommentary(config,publish){
  await Promise.all([Commentary.init(),Budget.init()])
  let busy
  function tick(){
    if(!busy)busy=work('demo',{fillMs:75000,...config},publish).catch(()=>console.warn('Commentary cycle interrupted')).finally(()=>{busy=null})
  }
  const timer=setInterval(tick,config.batchMs??3000)
  tick()
  return async()=>{clearInterval(timer);await busy}
}
