import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {setTimeout as sleep} from 'node:timers/promises'
import mongoose from 'mongoose'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import WebSocket from 'ws'
import {Match,Ball} from '../../src/models/cricket.js'
import {initialize,advance} from '../../src/simulator/runner.js'
import {score,newInnings,teams} from '../../src/simulator/cricket.js'
import {attachHub,OrderedFeed} from '../../src/websocket/hub.js'

const config={origin:'http://localhost:5173'}
let mongo
before(async()=>{
  mongo=await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:[{launchTimeout:60000}]})
  await mongoose.connect(mongo.getUri('sockets'))
  await initialize(1)
  await Match.create({_id:'other',cycle:1,innings:1,head:0,dueAt:new Date()})
})
after(async()=>{await mongoose.disconnect();await mongo?.stop()})

async function listen(t,options){
  const server=createServer()
  const hub=attachHub(server,config,options)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='ws://127.0.0.1:'+server.address().port
  t.after(async()=>{await hub.close();server.close()})
  return {url,hub}
}
function open(url,since=0,id='demo',options={}) {
  const ws=new WebSocket(url+'/ws?matchId='+id+'&since='+since,options)
  const frames=[]
  ws.on('message',data=>frames.push(JSON.parse(data)))
  return {ws,frames,seqs:()=>frames.filter(e=>e.type==='ball').map(e=>e.seq)}
}
async function until(ok){
  const end=Date.now()+5000
  while(!ok()){
    if(Date.now()>end) assert.fail('Timed out waiting for socket')
    await sleep(10)
  }
}
const head=async()=> (await Match.findById('demo')).head

test('upgrade validates origin, room, query, cursor and read-only policy',async t=>{
  const {url}=await listen(t)
  for(const [path,status,origin] of [
    ['/ws',400],['/ws?matchId=unknown',404],['/x',404],
    ['/ws?matchId=demo&since=-1',400],['/ws?matchId=demo&since=1&since=2',400],
    ['/ws?matchId=demo&since=999999',409],['/ws?matchId=demo',403,'https://invalid.example']
  ]){
    const ws=new WebSocket(url+path,{origin})
    const [,response]=await once(ws,'unexpected-response')
    assert.equal(response.statusCode,status)
    response.resume()
  }
  const {ws}=open(url,0,'demo',{origin:config.origin})
  await once(ws,'open')
  ws.send('write')
  assert.equal((await once(ws,'close'))[0],1008)
})

test('pause replay, commit new balls, delay and repeat notifications while replaying',async t=>{
  const a=await advance(0), b=await advance(0)
  const pause=Promise.withResolvers(),entered=Promise.withResolvers()
  const {url,hub}=await listen(t,{readPage:async(matchId,from,to)=>{
    entered.resolve()
    await pause.promise
    return Ball.find({matchId,seq:{$gte:from,$lte:to}}).sort({seq:1}).lean()
  }})
  const main=open(url,a.seq-1),other=open(url,0,'other')
  await entered.promise
  await until(()=>other.frames.length)
  const c=await advance(0),d=await advance(0)
  for(const item of [d,b,c,c,d]) hub.publish(item)
  assert.deepEqual(main.frames,[])
  pause.resolve()
  await until(()=>main.frames.some(f=>f.type==='sync'))
  assert.deepEqual(main.seqs(),[a.seq,b.seq,c.seq,d.seq])
  const e=await advance(0)
  hub.publish(e)
  hub.publish(e)
  await until(()=>main.seqs().length>=5)
  assert.deepEqual(main.seqs(),[a.seq,b.seq,c.seq,d.seq,e.seq])
  assert.deepEqual(other.seqs(),[])
})
test('repair missing intermediate and final notifications from MongoDB',async t=>{
  const {url,hub}=await listen(t,{repairMs:80})
  const client=open(url,await head())
  await until(()=>client.frames.length)
  const a=await advance(0), b=await advance(0)
  hub.publish(b)
  const c=await advance(0)
  await until(()=>client.seqs().length>=3)
  assert.deepEqual(client.seqs(),[a.seq,b.seq,c.seq])
})
test('reconnect across innings and cycle with a fresh gateway, then live',async t=>{
  const start=await head()
  const first=await listen(t)
  const a=open(first.url,start)
  await until(()=>a.frames.length)
  const live=await advance(0)
  first.hub.publish(live)
  await until(()=>a.seqs().length===1)
  const closed=once(a.ws,'close')
  await first.hub.close()
  assert.equal((await closed)[0],1001)
  const expected=[]
  let ball
  do {
    ball=await advance(0)
    expected.push(ball.seq)
  } while(!ball.endsCycle)
  expected.push((await advance(0)).seq)
  const second=await listen(t)
  const b=open(second.url,live.seq)
  await until(()=>b.frames.some(e=>e.type==='sync'))
  const next=await advance(0)
  second.hub.publish(next)
  expected.push(next.seq)
  await until(()=>b.seqs().length>=expected.length)
  assert.deepEqual(b.seqs(),expected)
})
test('heartbeat removes silent sockets and retains responsive ones',async t=>{
  const {url}=await listen(t,{heartbeatMs:150})
  const high=await head()
  const silent=open(url,high,'demo',{autoPong:false}), good=open(url,high)
  const code=await once(silent.ws,'close',{signal:AbortSignal.timeout(4000)})
  assert.equal(code[0],1006)
  assert.equal(good.ws.readyState,WebSocket.OPEN)
})
test('overloaded client closed with 1013 without advancing its cursor',()=>{
  const ws={readyState:WebSocket.OPEN,bufferedAmount:2097153,close(code){this.code=code}}
  const feed=new OrderedFeed(ws,'demo',10)
  feed.offer(11,'payload')
  assert.equal(ws.code,1013)
  assert.equal(feed.next,11)
})

test('three indexed replay pages stay contiguous while a new delivery is published',async t=>{
  const matchId='paged'
  const rows=[]
  let cycle=0,state
  for(let seq=1;seq<=506;seq++){
    if(!state||state.closed){
      state=newInnings({matchId,cycle:++cycle,teams,firstBat:'DEL',oversLimit:20},1)
    }
    const delivery=score(state,{bat:seq%2},seq,new Date())
    rows.push(delivery.ball)
    state=delivery.state
  }
  await Ball.insertMany(rows.slice(0,505))
  await Match.create({_id:matchId,head:505,cycle,innings:1,dueAt:new Date()})
  const {url,hub}=await listen(t)
  const fan=open(url,0,matchId)
  await once(fan.ws,'open')
  await Ball.create(rows.at(-1))
  await Match.updateOne({_id:matchId},{head:506})
  hub.publish(rows.at(-1))
  await until(()=>fan.seqs().length===506)
  assert.deepEqual(fan.seqs(),rows.map(row=>row.seq))
})

test('slow reader pauses independently, then drains queued live deliveries in order',async()=>{
  const slowFrames=[],fastFrames=[]
  const writer=(bytes,output)=>({readyState:WebSocket.OPEN,bufferedAmount:bytes,
    send(frame){output.push(frame)},close(){assert.fail('Unexpected close')}})
  const slow=new OrderedFeed(writer(600000,slowFrames),'demo',0)
  const fast=new OrderedFeed(writer(0,fastFrames),'demo',0)
  for(const feed of [slow,fast]){
    feed.ready=feed.synced=true
    feed.offer(1,'one')
    feed.offer(2,'two')
  }
  assert.deepEqual(fastFrames,['one','two'])
  assert.deepEqual(slowFrames,[])
  slow.ws.bufferedAmount=0
  await until(()=>slowFrames.length===2)
  assert.deepEqual(slowFrames,fastFrames)
})

test('chat reaches its own room only and leaves ball cursors alone',async t=>{
  const {hub,url}=await listen(t)
  const a=open(url,await head()),b=open(url,0,'other')
  await until(()=>[a,b].every(c=>c.frames.some(f=>f.type==='sync')))
  hub.publishChat('demo',{number:1,text:'Nice'})
  hub.publishChat('other',{number:1,text:'Other'})
  await until(()=>[a,b].every(c=>c.frames.some(f=>f.type==='chat')))
  assert.deepEqual(a.frames.filter(f=>f.type==='chat').map(f=>f.message.text),['Nice'])
  assert.deepEqual(b.frames.filter(f=>f.type==='chat').map(f=>f.message.text),['Other'])
  assert.equal(a.seqs().length,0)
  a.ws.close();b.ws.close()
})
