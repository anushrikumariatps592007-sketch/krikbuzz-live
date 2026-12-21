import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import {z} from 'zod'
import {publicUser} from '../models/User.js'

const password = z.string().min(6).refine(value => value.trim().length > 0 && Buffer.byteLength(value) <= 72)
export const login = z.object({
  email:z.string().trim().toLowerCase().max(254).email(),
  password
}).strict()
export const signup = login.extend({name:z.string().trim().min(1).max(60)})
export const hashPassword = value => bcrypt.hash(value,12)
export function session(user,config) {
  const token = jwt.sign({role:user.role,version:user.tokenVersion},config.secret,{
    algorithm:'HS256', subject:user.id, expiresIn:'30m',
    issuer:config.issuer, audience:config.audience
  })
  return {token,user:publicUser(user)}
}
