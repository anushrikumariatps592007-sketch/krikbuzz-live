import bcrypt from 'bcrypt'
import {randomBytes} from 'node:crypto'
import {User} from '../models/User.js'
import {signup,login,hashPassword,session} from '../services/auth.js'

const dummy = hashPassword(randomBytes(24).toString('hex'))
export const register = config => async (req,res) => {
  const parsed = signup.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({error:'Check your name, email and password (6 characters minimum, 72 bytes maximum).'})
  const {name,email,password} = parsed.data
  const user = await User.create({name,email,passwordHash:await hashPassword(password),role:'fan'})
  res.status(201).json(session(user,config))
}

export const signIn = config => async (req,res) => {
  const parsed = login.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({error:'Check your email and password.'})
  const {email,password} = parsed.data
  const user = await User.findOne({email}).select('+passwordHash')
  const valid = await bcrypt.compare(password,user?.passwordHash || await dummy)
  if (!valid || !user?.active) return res.status(401).json({error:'Incorrect email or password.'})
  res.json(session(user,config))
}
