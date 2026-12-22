import {randomUUID} from 'node:crypto'
import {User} from '../src/models/User.js'
import {hashPassword} from '../src/services/auth.js'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import {createServer} from 'vite'
import {settings} from '../src/config/settings.js'
import {start} from '../src/main.js'

const mongo=await MongoMemoryReplSet.create({replSet:{count:1}})
const origin='http://localhost:5184'
const target='http://127.0.0.1:4084'
const web=await createServer({root:'client',server:{port:5184,proxy:{
  '/api':target,'/ws':{target,ws:true}
}}})
const config=settings(true)
config.fillMs=10000
if(process.env.LIVE_M6_TEST!=='1')config.generate=async(lane,prompt,input)=>lane==='ask'?{key:'score',answer:input.facts.score}:
  input.map(f=>({seq:f.seq,text:f.bowler+' to '+f.striker+', '+f.outcome+'.'}))
else config.commentaryLimit=2
if(process.env.LIVE_CHAT_TEST!=='1')config.moderate=async text=>text!=='QA blocked'
await start({...config,origin,port:4084},mongo.getUri('browser'),async()=>{
  await web.close()
  await mongo.stop()
})
if(process.env.QA_ADMIN)await User.create({name:'QA Operator',email:'operator@example.test',role:'admin',passwordHash:await hashPassword(process.env.QA_ADMIN)})
await web.listen()
