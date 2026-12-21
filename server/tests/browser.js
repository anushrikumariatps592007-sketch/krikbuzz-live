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
await start({...settings(true),origin,port:4084},mongo.getUri('browser'),async()=>{
  await web.close()
  await mongo.stop()
})
await web.listen()
