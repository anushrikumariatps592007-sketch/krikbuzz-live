import {assistantRoutes} from './assistant.js'
import {chatRoutes} from './chat.js'
import {Router} from 'express'
import mongoose from 'mongoose'
import {Match,MatchCycle,Innings,Ball} from '../models/cricket.js'
import {scorecard} from '../simulator/cricket.js'
import {authenticated,adminOnly} from '../middleware/access.js'

import {predictionRoutes} from './predictions.js'
import {windowFor} from '../services/predictions.js'

export const ballView=ball=>({type:'ball',...ball})

async function snapshot(session) {
  const matches=[]
  for(const match of await Match.find().session(session).lean()) {
    const matchId=match._id
    const scope={matchId,cycle:match.cycle}
    const cycle=await MatchCycle.findOne(scope,'-_id').session(session).lean().orFail()
    const cards=await Innings.find(scope,'-_id').sort({innings:1}).session(session).lean()
    const last=await Ball.find(scope,'-_id').sort({seq:-1}).limit(6).session(session).lean()
    const previous=match.cycle>1?await MatchCycle.findOne({matchId,cycle:match.cycle-1},
      'cycle result endSeq -_id').session(session).lean():null
    matches.push({
      id:matchId,simulated:true,status:cycle.status,teams:cycle.teams,cycle:match.cycle,
      innings:match.innings,head:match.head,startSeq:cycle.startSeq,lastBallAt:match.lastBallAt,
      stalled:Date.now()-match.dueAt.getTime()>3000,
      oversLimit:cycle.oversLimit,scorecard:cards.map(scorecard),
      open:windowFor(match,last[0],cycle.oversLimit),lastBalls:last.reverse().map(ballView),previous
    })
  }
  return {matches}
}

export function matchRouter(config,simulator) {
  const router=Router()
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next()})
  predictionRoutes(router,config)
  chatRoutes(router,config)
  assistantRoutes(router,config)
  router.get('/',async(_req,res)=>{
    res.json(await mongoose.connection.transaction(snapshot,{readConcern:{level:'snapshot'}}))
  })
  router.get('/:id/balls',async(req,res)=>{
    const since=req.query.since??'0'
    if(typeof since!=='string'||!/^\d+$/.test(since)||!Number.isSafeInteger(Number(since))) {
      return res.status(400).json({error:'Invalid sequence.'})
    }
    const match=await Match.findById(req.params.id).lean()
    if(!match) return res.status(404).json({error:'Match not found.'})
    if(Number(since)>match.head) return res.status(409).json({error:'Cursor ahead of match.'})
    const cursor=Ball.find({matchId:match._id,seq:{$gt:Number(since),$lte:match.head}},'-_id')
      .sort({seq:1}).lean().cursor({batchSize:250})
    res.type('json')
    res.write('{"balls":[')
    let first=true
    try {
      for await(const ball of cursor) {
        if(res.destroyed) break
        const ok=res.write((first?'':',')+JSON.stringify(ballView(ball)))
        first=false
        if(!ok) await new Promise(resolve=>{
          function done() {
            res.off('drain',done)
            res.off('close',done)
            resolve()
          }
          res.once('drain',done)
          res.once('close',done)
        })
      }
      res.end(']}')
    } finally {
      await cursor.close()
    }
  })
  router.post('/:id/simulate',authenticated(config),adminOnly,async(req,res)=>{
    if(req.params.id!=='demo') return res.status(404).json({error:'Match not found.'})
    if(!simulator) return res.status(503).json({error:'Simulator unavailable.'})
    await simulator.wake()
    const match=await Match.findById(req.params.id).lean().orFail()
    res.json({matchId:match._id,running:true,head:match.head})
  })
  return router
}
