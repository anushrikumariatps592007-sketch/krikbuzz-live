import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import {authRouter} from './routes/auth.js'
import {matchRouter} from './routes/matches.js'
import {authenticated,adminOnly} from './middleware/access.js'

export function createApp(config,simulator) {
  const app = express()
  app.use(helmet(),cors({origin:config.origin}),express.json({limit:'8kb'}))
  app.get('/api/health',(_req,res)=>res.json({status:'ok'}))
  app.use('/api/auth',authRouter(config))
  app.use('/api/matches',matchRouter(config,simulator))
  app.get('/ws',(_req,res)=>res.status(426).set('Upgrade','websocket').end())
  app.get('/api/admin/status',authenticated(config),adminOnly,(_req,res)=>{
    res.set('Cache-Control','no-store').json({status:'ok'})
  })
  app.use((_req,res)=>res.status(404).json({error:'Route not found.'}))
  app.use((err,_req,res,_next)=>{
    if(res.headersSent) return _next(err)
    if (err.code === 11000 && err.keyPattern?.email) return res.status(409).json({error:'Email already registered.'})
    if (err.status === 413) return res.status(413).json({error:'Request too large.'})
    if (err.status === 400) return res.status(400).json({error:'Invalid JSON.'})
    res.status(500).json({error:'Request failed. Please try again.'})
  })
  return app
}
