import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {writeFile,mkdir} from 'node:fs/promises'
import {WebSocket} from 'ws'
import mongoose from 'mongoose'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import {createApp} from '../../src/app.js'
import {settings} from '../../src/config/settings.js'
import {startSimulator} from '../../src/simulator/runner.js'
import {attachHub} from '../../src/websocket/hub.js'
import {Ball,Match} from '../../src/models/cricket.js'

const mongo=await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:[{launchTimeout:60000}]})
const config=settings(true)
const fans=Array.from({length:50},()=>({rows:[],closed:[]}))
const head=async()=> (await Match.findById('demo').lean()).head
const waits=[]
const elapsed=start=>Number(process.hrtime.bigint()-start)/1e6
let server,hub,simulator
async function listen(){
  server=createServer()
  hub=attachHub(server,config)
  simulator=await startSimulator(hub.publish)
  server.on('request',createApp(config,simulator))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
}
async function shutdown(){
  await simulator.stop()
  const drained=new Promise(resolve=>server.close(resolve))
  await hub.close()
  await drained
}

async function connect(fan,measure=false) {
  const since=fan.rows.at(-1)??0
  const started=process.hrtime.bigint()
  const socket=new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws?matchId=demo&since='+since)
  fan.socket=socket
  socket.on('close',code=>fan.closed.push(code))
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Timed out during replay')),15000)
    socket.on('error',reject)
    socket.on('message',raw=>{
      const frame=JSON.parse(raw)
      if(frame.type==='ball') fan.rows.push(frame.seq)
      else if(frame.type==='sync'){
        clearTimeout(timeout)
        if(measure) {
          waits.push(elapsed(started))
          measure=false
        }
        resolve()
      }
    })
  })
}

try {
  await mongoose.connect(mongo.getUri('reconnect'))
  await listen()
  await Promise.all(fans.map(f=>connect(f)))
  const disconnected=fans.slice(0,10)
  const from=await head()
  await Promise.all(disconnected.map(async f=>{
    const closed=once(f.socket,'close')
    f.socket.terminate()
    await closed
  }))
  await sleep(15000)
  const through=await head()
  assert.ok(through>from)
  await Promise.all(disconnected.map(f=>connect(f,true)))
  await sleep(2500)
  // Restart the HTTP listener and hub, then resubscribe everyone at once.
  await shutdown()
  await listen()
  await sleep(2400)
  await Promise.all(fans.map(f=>connect(f,true)))
  await sleep(2800)
  await simulator.stop()
  await sleep(1000)
  const expected=(await Ball.find({matchId:'demo'}).sort({seq:1}).lean()).map(b=>b.seq)
  for(const [index,fan] of fans.entries()){
    assert.deepEqual(fan.rows,expected)
    assert.deepEqual(fan.closed,index<10?[1006,1001]:[1001])
  }
  const result={
    clients:fans.length,networkDrops:10,offlineMs:15000,missedDuringOutage:through-from,
    simultaneousGatewayReconnects:50,expectedSequences:expected,
    exactMatches:fans.length,maxTenReconnectMs:Math.max(...waits.slice(0,10)),
    maxFiftyReconnectMs:Math.max(...waits.slice(10)),handshakeToSyncMs:waits
  }
  const dir=new URL('../../../docs/evidence/',import.meta.url)
  await mkdir(dir,{recursive:true})
  await writeFile(new URL('ws-reconnect.json',dir),JSON.stringify(result,null,2)+'\n')
  console.log('All clients matched MongoDB',result)
} finally {
  for(const fan of fans) fan.socket?.terminate()
  if(server?.listening) await shutdown()
  await mongoose.disconnect()
  await mongo.stop()
}
