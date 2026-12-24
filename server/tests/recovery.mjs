import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import {settings} from '../src/config/settings.js'
import {initialize,startSimulator} from '../src/simulator/runner.js'
import {Ball,Match} from '../src/models/cricket.js'
import {startCommentary,Commentary,work} from '../src/services/commentary.js'
import {usage} from '../src/services/ai.js'
import {setTimeout as sleep} from 'node:timers/promises'
import {createServer} from 'node:http'
import {attachHub} from '../src/websocket/hub.js'
import WebSocket from 'ws'
import {once} from 'node:events'
// Opt-in only. This initializes a fresh development match and consumes provider quota.
if(!process.argv.includes('--approved-clean-dev'))process.exit(2)
const uri=process.env.MONGODB_URI
assert.equal(uri,'mongodb://127.0.0.1:27027/krikbuzz_dev?replicaSet=krikbuzz')
assert.ok(process.env.GEMINI_API_KEY)
const cfg=settings()
const connect=()=>mongoose.connect(uri,{family:4})
await connect()
assert.equal(await Match.countDocuments(),0);assert.equal(await Ball.countDocuments(),0)
await initialize()
const txn=f=>mongoose.connection.transaction(f)
await assert.rejects(txn(async session=>{
 await Match.updateOne({_id:'demo'},{$inc:{head:123}},{session})
 assert.equal((await Match.findById('demo').session(session)).head,123)
 throw Error('rollback probe')
}),/rollback probe/)
assert.equal((await Match.findById('demo')).head,0)
const first=await startSimulator(()=>{})
await first.stop()
const base=(await Match.findById('demo')).head
assert.equal(base,await Ball.countDocuments())
await mongoose.disconnect()
await connect()
await initialize()
console.log('rollback and persisted head',base)
const server=createServer(),hub=attachHub(server,cfg)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const clients=[],commits=new Map(),lat=[]
let replay=0,peak=0,errors=0
async function join(c){
 const ws=c.ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws?matchId=demo&since='+c.seq)
 ws.on('message',raw=>{
 const b=JSON.parse(raw)
 if(b.type!=='ball')return
 if(b.seq!==++c.seq)errors++
 if(c.until>=b.seq)replay++
 else lat.push(performance.now()-commits.get(b.seq))
 })
 await once(ws,'open')
}
for(let i=0;i<50;i++){const c={seq:base};clients.push(c);await join(c)}
await sleep(500)
const start=performance.now()
const sim=await startSimulator(b=>{commits.set(b.seq,performance.now());hub.publish(b)})
const stop=await startCommentary(cfg,hub.publishCommentary)
for(let i=1;i<=30;i++){
 await sleep(Math.max(0,start+i*10000-performance.now()))
 const n=await Commentary.countDocuments({state:'ready'})
 peak=Math.max(peak,base+commits.size-n)
 console.log(i*10,commits.size,n,usage.requests)
 if(i===2)for(const c of clients)c.ws.close()
 if(i===3)await Promise.all(clients.map(c=>{c.until=base+commits.size;return join(c)}))
}
await sim.stop()
const elapsed=performance.now()-start
const cutoff=await Commentary.countDocuments({state:'ready'})
await stop()
await work('demo',cfg)
const head=(await Match.findById('demo')).head
const ready=await Commentary.find({seq:{$gt:base},state:'ready'}).lean()
const delays=ready.map(r=>r.readyAt-r.at)
const times=[...commits.values()]
console.log(JSON.stringify({base,head,elapsed,count:await Ball.countDocuments(),first:[...commits.keys()][0],cutoffIncludingBase:cutoff,ready:ready.length,peak,avg:delays.reduce((a,b)=>a+b,0)/delays.length,max:Math.max(...delays),maxGap:Math.max(...times.slice(1).map((v,i)=>v-times[i])),usage,live:lat.length,maxWs:Math.max(...lat),replay,errors,caughtUp:clients.filter(c=>c.seq===head).length}))
for(const c of clients)c.ws.close()
await hub.close()
server.close()
await mongoose.disconnect()
