import {bridge} from './websocket/bus.js'
import {initChat} from './models/Chat.js'
import {startCommentary} from './services/commentary.js'
import mongoose from 'mongoose'
import {createServer} from 'node:http'
import {attachHub} from './websocket/hub.js'
import {createApp} from './app.js'
import {settings} from './config/settings.js'
import {User} from './models/User.js'
import {startSimulator} from './simulator/runner.js'
import {pathToFileURL} from 'node:url'

export async function start(config,uri,cleanup) {
  if (!uri) throw Error('Missing MONGODB_URI')
  await mongoose.connect(uri,{serverSelectionTimeoutMS:8000})
  await Promise.all([User.init(),initChat()])
  const server=createServer()
  const hub=bridge(attachHub(server,config),config.redisUrl,config.redisChannel)
  const simulator=await startSimulator(hub.publish)
  const stopCommentary=config.disableWorker?async()=>{}:await startCommentary(config,hub.publishCommentary)
  server.on('request',createApp({...config,publishChat:hub.publishChat},simulator))
  server.listen(config.port, '127.0.0.1',()=>{
    console.log('API listening on http://127.0.0.1:'+server.address().port)
  })
  let stopping=false
  const stop = async () => {
    if(stopping) return
    stopping=true
    const drained=new Promise(resolve=>server.close(resolve))
    await simulator.stop()
    await stopCommentary()
    await Promise.all([hub.close(),drained])
    await mongoose.disconnect()
    await cleanup?.()
    process.off('SIGTERM',stop)
    process.off('SIGINT',stop)
  }
  process.once('SIGTERM',stop)
  process.once('SIGINT',stop)
  return {server,simulator,stop}
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  start(settings(),process.env.MONGODB_URI).catch(()=>{
    console.error('Startup failed. Check configuration and MongoDB access.')
    process.exit(1)
  })
}
