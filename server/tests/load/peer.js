import {parentPort,workerData} from 'node:worker_threads'
import mongoose from 'mongoose'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {attachHub} from '../../src/websocket/hub.js'
import {bridge} from '../../src/websocket/bus.js'
await mongoose.connect(workerData.uri)
const server=createServer()
const peer=bridge(attachHub(server,{}),workerData.redis,workerData.channel)
if(!await peer.ready)throw Error('Redis unavailable')
server.listen(0,'127.0.0.1')
await once(server,'listening')
parentPort.postMessage(server.address().port)
parentPort.once('message',async()=>{
  parentPort.postMessage(peer.received())
  await peer.close()
  server.close()
  await mongoose.disconnect()
})
