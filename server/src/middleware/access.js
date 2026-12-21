import jwt from 'jsonwebtoken'
import {User} from '../models/User.js'

export const authenticated = config => async (req,res,next) => {
  const token = /^Bearer ([^ ]+)$/i.exec(req.get('authorization') || '')?.[1]
  let claims
  try {
    claims = jwt.verify(token,config.secret,{
      algorithms:['HS256'], issuer:config.issuer, audience:config.audience
    })
  } catch {
    return res.status(401).json({error:'Sign in again to continue.'})
  }
  const user = await User.findById(claims.sub)
  if (!user?.active || user.tokenVersion !== claims.version || claims.role !== user.role) {
    return res.status(401).json({error:'Session no longer valid.'})
  }
  req.user = user
  next()
}

export function adminOnly(req,res,next) {
  if (req.user.role !== 'admin') return res.status(403).json({error:'Admin access required.'})
  next()
}
