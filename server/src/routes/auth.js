import {Router} from 'express'
import {rateLimit} from 'express-rate-limit'
import {register,signIn,browserSession} from '../controllers/auth.js'
import {authenticated} from '../middleware/access.js'
import {publicUser} from '../models/User.js'

const limiter = (limit,skipSuccessfulRequests=false) => rateLimit({
  windowMs:600000,limit,skipSuccessfulRequests,standardHeaders:'draft-7',legacyHeaders:false,
  message:{error:'Too many attempts. Please try again later.'}
})

export function authRouter(config) {
  const routes = Router()
  routes.use((_req,res,next) => { res.set('Cache-Control','no-store'); next() })
  browserSession(routes,config,authenticated(config))
  routes.post('/signup',limiter(10),register(config))
  const perAccount=rateLimit({
    windowMs:600000,limit:5,skipSuccessfulRequests:true,
    keyGenerator:req=>req.body.email.trim().toLowerCase(),
    skip:req=>typeof req.body?.email!=='string'||req.body.email.length>254,
    standardHeaders:'draft-7',legacyHeaders:false,
    message:{error:'Too many attempts. Please try again later.'}
  })
  routes.post('/login',limiter(20,true),perAccount,signIn(config))
  routes.get('/me',authenticated(config),(req,res) => res.json({user:publicUser(req.user)}))
  return routes
}
