import bcrypt from 'bcrypt'
import {randomBytes} from 'node:crypto'
import {User,publicUser} from '../models/User.js'
import {signup,login,hashPassword,session} from '../services/auth.js'

const options=config=>({httpOnly:true,sameSite:'strict',secure:config.origin.startsWith('https:'),path:'/api/auth'})
export function sessionResponse(req,res,config,user){
  const data=session(user,config)
  if(req.get('X-Krikbuzz')==='browser'){
    res.cookie('kb_session',data.token,{...options(config),maxAge:1800000})
  }
  res.json(data)
}
export function browserSession(router,config,verify){
  const browser=(req,res,next)=>{
    if(req.get('X-Krikbuzz')!=='browser'||(req.get('Origin')&&req.get('Origin')!==config.origin)){
      return res.sendStatus(403)
    }
    next()
  }
  router.post('/logout',browser,(_req,res)=>{
    res.clearCookie('kb_session',options(config)).json({ok:true})
  })
  router.post('/restore',browser,async(req,res,next)=>{
    const token=req.headers.cookie?.match(/(?:^|; *)kb_session=([\w.-]+)/)?.[1]
    if(!token)return res.json({})
    req.headers.authorization='Bearer '+token
    // Reuse the bearer checks and return the original expiry.
    const invalid={status(){return this},json(){res.clearCookie('kb_session',options(config)).json({})}}
    await verify(req,invalid,()=>res.json({token,user:publicUser(req.user)}))
  })
}

const dummy = hashPassword(randomBytes(24).toString('hex'))
export const register = config => async (req,res) => {
  const parsed = signup.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({error:'Check your name, email and password (6 characters minimum, 72 bytes maximum).'})
  const {name,email,password} = parsed.data
  const user = await User.create({name,email,passwordHash:await hashPassword(password),role:'fan'})
  sessionResponse(req,res.status(201),config,user)
}

export const signIn = config => async (req,res) => {
  const parsed = login.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({error:'Check your email and password.'})
  const {email,password} = parsed.data
  const user = await User.findOne({email}).select('+passwordHash')
  const valid = await bcrypt.compare(password,user?.passwordHash || await dummy)
  if (!valid || !user?.active) return res.status(401).json({error:'Incorrect email or password.'})
  sessionResponse(req,res,config,user)
}
