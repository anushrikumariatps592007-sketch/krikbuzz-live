import mongoose from 'mongoose'
import {Innings} from '../models/cricket.js'
import {overs} from '../simulator/cricket.js'

export const Summary=mongoose.model('Summary',new mongoose.Schema({
  _id:String,lines:[String],model:String,due:Date,tries:Number
}))
const Daily=mongoose.model('SummaryBudget',new mongoose.Schema({_id:String,used:Number}))

export function choices(s){
  const bat=s.batters.filter(b=>b.faced).sort((a,b)=>b.runs-a.runs)[0]
  const bowl=s.bowlers.filter(b=>b.attempts).sort((a,b)=>b.wickets-a.wickets||a.conceded-b.conceded)[0]
  const score=s.runs+'/'+s.wickets+' in '+overs(s.legal)+' overs.'
  const figures=bowl.wickets+' for '+bowl.conceded
  return [
    [s.batting+' finished on '+score,'Final score for '+s.batting+': '+score],
    bat?[bat.name+' led with '+bat.runs+' off '+bat.faced+' balls.',bat.name+' scored '+bat.runs+' runs, including '+bat.sixes+' sixes.']:['No batter faced a ball.'],
    [bowl.name+' took '+figures+'.',bowl.name+' returned '+figures+' in '+overs(bowl.legal)+' overs.']
  ]
}

export async function summarize(s,config){
  const options=choices(s)
  const result=await config.generate('summary','Write a three-line innings recap. Choose one exact sentence from each row, in order. Return only these three lines.',options,{type:'ARRAY',items:{type:'STRING'}})
  if(!Array.isArray(result)||result.length!==3||options.some((row,i)=>!row.includes(result[i])))throw Error('Unsupported claim')
  return result
}

export async function summary(req,res,config){
  const cycle=Number(req.query.cycle),innings=Number(req.query.innings)
  if(!Number.isSafeInteger(cycle)||cycle<1||![1,2].includes(innings))return res.sendStatus(400)
  const key={matchId:req.params.id,cycle,innings,closed:true}
  const s=await Innings.findOne(key).lean()
  if(!s)return res.status(404).json({error:'No completed innings'})
  const id=String(s._id)
  await Summary.updateOne({_id:id},{$setOnInsert:{tries:0,due:new Date(0)}},{upsert:true})
  const job=await Summary.findOneAndUpdate({_id:id,tries:{$lt:3},due:{$lte:new Date()},'lines.0':{$exists:false}},
    {$inc:{tries:1},$set:{due:new Date(Date.now()+60000)}},{returnDocument:'after'})
  if(job){
    const day=new Date().toISOString().slice(0,10)
    await Daily.updateOne({_id:day},{$setOnInsert:{used:0}},{upsert:true})
    if(await Daily.findOneAndUpdate({_id:day,used:{$lt:40}},{$inc:{used:1}})){
      try{
        const lines=await summarize(s,config)
        await Summary.updateOne({_id:id,tries:job.tries},{$set:{lines,model:config.model}})
      }catch{/* Leave unavailable until the retry window. */}
    }else await Summary.updateOne({_id:id},{$inc:{tries:-1},$set:{due:new Date(Date.parse(day)+86400000)}})
  }
  const row=await Summary.findById(id).lean()
  res.json({cycle,innings,lines:row.lines||[]})
}
