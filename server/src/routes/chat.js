import {randomUUID} from 'node:crypto'
import mongoose from 'mongoose'
import {z} from 'zod'
import {Chat,ChatHead,Quota} from '../models/Chat.js'
import {Match} from '../models/cricket.js'
import {authenticated} from '../middleware/access.js'
import {moderate} from '../services/ai.js'

const body=z.object({text:z.string().trim().min(1).refine(t=>Array.from(t).length<=300)}).strict()
const view=({number,name,text,at})=>({number,name,text,at})

async function admit(id){
  const q=await Quota.findOneAndUpdate({_id:id},[{$set:{
    times:{$slice:[{$concatArrays:[{$filter:{input:{$ifNull:['$times',[]]},as:'t',
      cond:{$gt:['$$t',{$subtract:['$$NOW',10000]}]}}},['$$NOW']]},-6]},
    expires:{$add:['$$NOW',60000]}
  }}],{updatePipeline:true,upsert:true,returnDocument:'after'})
  return q.times.length<=5
}

export function chatRoutes(router,config){
  router.get('/:id/chat',async(req,res)=>{
    const matchId=req.params.id
    if(!await Match.exists({_id:matchId}))return res.status(404).json({error:'Unknown match.'})
    const since=req.query.since
    if(since!==undefined&&(typeof since!=='string'||!/^\d+$/.test(since)||!Number.isSafeInteger(+since)))
      return res.status(400).json({error:'Invalid chat cursor.'})
    const recent=since===undefined
    const rows=await Chat.find(recent?{matchId}:{matchId,number:{$gt:+since}})
      .sort({number:recent?-1:1}).limit(100).lean()
    res.json({messages:(recent?rows.reverse():rows).map(view)})
  })
  router.post('/:id/chat',authenticated(config),async(req,res)=>{
    const matchId=req.params.id
    const userId=req.user._id
    const requestId=req.get('Idempotency-Key')??randomUUID()
    const parsed=body.safeParse(req.body)
    if(!parsed.success||!/^[-\w]{1,80}$/.test(requestId))return res.status(400).json({error:'Enter 1–300 characters.'})
    if(!await Match.exists({_id:matchId}))return res.status(404).json({error:'Unknown match.'})
    const text=parsed.data.text
    const key={matchId,userId,requestId}
    const conflict=()=>res.status(409).json({error:'Already sent. Check chat history.'})
    if(await Chat.exists(key))return conflict()
    if(!await admit(req.user.id))return res.status(429).set('Retry-After','10').json({error:'Please wait 10 seconds before trying again.'})
    let allowed
    try{allowed=await (config.moderate??moderate)(text)}
    catch(error){
      console.warn('Chat withheld',error?.name==='TimeoutError'?'timeout':'no verified decision')
      return res.status(503).json({error:'Moderation unavailable. Nothing sent. Try again later.'})}
    if(allowed!==true)return res.status(422).json({error:'Please keep the discussion respectful and rephrase.'})
    try{
      await ChatHead.updateOne({_id:matchId},{$setOnInsert:{number:0}},{upsert:true})
      const message=await mongoose.connection.transaction(async session=>{
        const {number}=await ChatHead.findOneAndUpdate({_id:matchId},{$inc:{number:1}},{session,returnDocument:'after'})
        const [row]=await Chat.create([{...key,number,text,name:req.user.name,at:new Date()}],{session})
        return view(row)
      },{writeConcern:{w:'majority'}})
      config.publishChat?.(matchId,message)
      res.status(201).json({message})
    }catch(e){if(e.code===11000)return conflict();throw e}
  })
}
