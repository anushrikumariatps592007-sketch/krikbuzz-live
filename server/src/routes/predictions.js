import {z} from 'zod'
import {rateLimit} from 'express-rate-limit'
import {authenticated} from '../middleware/access.js'
import {Match} from '../models/cricket.js'
import {Prediction,buckets} from '../models/Prediction.js'
import {place,personal,rankings} from '../services/predictions.js'

const pick=z.object({innings:z.int().min(1).max(2),over:z.int().min(1).max(20),bucket:z.enum(buckets)}).strict()
const load=async(req,res,next)=>{
  req.match=await Match.findById(req.params.id,'cycle').lean()
  if(!req.match) return res.status(404).json({error:'Match not found.'})
  next()
}
export function predictionRoutes(router,config){
  const auth=authenticated(config)
  const limit=rateLimit({windowMs:60000,limit:60,keyGenerator:req=>req.user.id,
    message:{error:'Too many submissions. Try again shortly.'}})
  router.post('/:id/predictions',auth,limit,load,async(req,res)=>{
    if(req.user.role!=='fan') return res.status(403).json({error:'Fan account required.'})
    const input=pick.safeParse(req.body)
    if(!input.success) return res.status(400).json({error:'Invalid innings, over or run range.'})
    const {_id,cycle}=req.match
    if(req.get('If-Match')!==undefined && req.get('If-Match')!=='"'+cycle+'"'){
      return res.status(409).json({error:'Match changed. Choose again.'})
    }
    try {
      const row=await place(_id,cycle,req.user._id,input.data)
      if(!row) return res.status(409).json({error:'Prediction window closed. Choose the next over.'})
      res.status(201).json({prediction:{id:row.id,cycle,...input.data,state:row.state}})
    } catch(error){
      if(error.code!==11000) throw error
      res.status(409).json({error:'You already predicted this over.'})
    }
  })
  router.get('/:id/predictions',auth,load,async(req,res)=>res.json(await personal(req.match._id,req.user._id)))
  router.get('/:id/leaderboard/previous',load,async(req,res)=>{
    const matchId=req.match._id
    const row=await Prediction.findOne({matchId,state:'settled',cycle:{$lt:req.match.cycle}})
      .sort({cycle:-1}).select('cycle').lean()
    res.json(row?await rankings(matchId,row.cycle):{cycle:null,leaderboard:[]})
  })
  router.get('/:id/leaderboard',load,async(req,res)=>res.json(await rankings(req.match._id,req.match.cycle)))
}
