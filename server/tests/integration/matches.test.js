import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import mongoose from 'mongoose'
import request from 'supertest'
import WebSocket from 'ws'
import {settings} from '../../src/config/settings.js'
import {createApp} from '../../src/app.js'
import {User} from '../../src/models/User.js'
import {session} from '../../src/services/auth.js'
import {Match,MatchCycle,Innings,Ball} from '../../src/models/cricket.js'
import {initialize,advance} from '../../src/simulator/runner.js'

let mongo,uri,child
const config={...settings(true),secret:randomBytes(32).toString('hex')}
const api=request(createApp(config,{wake:()=>advance()}))
const base='/api/matches/demo'
const log=()=>Ball.find({matchId:'demo'}).sort({seq:1}).lean()

before(async()=>{
  mongo=await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:[{launchTimeout:60000}]})
  uri=mongo.getUri('sim_test')
  await mongoose.connect(uri)
  await initialize(1)
})
async function stopBackend(){
  if(!child||child.exitCode!==null) return
  const exited=once(child,'exit')
  child.kill()
  await exited
  child=null
}
after(async()=>{await stopBackend();await mongoose.disconnect();await mongo?.stop()})

test('concurrent tick claims commit exactly one delivery and one score change',async()=>{
  const claims=await Promise.all(Array.from({length:8},()=>advance(60000)))
  assert.equal(claims.filter(Boolean).length,1)
  const balls=await log()
  const innings=await Innings.findOne()
  assert.equal(balls.length,1)
  assert.equal(innings.runs,balls[0].total)
  assert.equal(innings.legal,Number(balls[0].legal))
  assert.equal((await Match.findById('demo')).head,1)
})
test('simulate requires current admin and cannot accelerate play',async()=>{
  const token=async role=>session(await User.create({
    name:role,email:role+'@example.test',passwordHash:randomBytes(32).toString('hex'),role
  }),config).token
  await api.post(base+'/simulate').expect(401)
  await api.post(base+'/simulate').auth(await token('fan'),{type:'bearer'}).expect(403)
  const admin=await token('admin')
  await api.post(base+'/simulate').auth(admin,{type:'bearer'}).expect(200,{matchId:'demo',running:true,head:1})
  await api.post('/api/matches/other/simulate').auth(admin,{type:'bearer'}).expect(404)
})
test('transaction rolls back the head when the ball cannot persist',async()=>{
  await Match.updateOne({_id:'demo'},{dueAt:new Date(0)})
  const fake={...(await Ball.findOne().lean()),seq:2}
  delete fake._id
  await Ball.create(fake)
  await assert.rejects(advance(0),{code:11000})
  assert.equal((await Match.findById('demo')).head,1)
  await Ball.deleteOne({matchId:'demo',seq:2})
})
test('one-over fixture loops, sets chase target and preserves every sequence',async()=>{
  let ball
  do {
    ball=await advance(0)
    assert.ok(ball.seq<100)
  } while(!ball.endsCycle)
  await advance(0)
  const [first,second]=await Innings.find({cycle:1}).sort({innings:1})
  assert.equal(first.closed,true)
  assert.equal(second.target,first.runs+1)
  assert.equal(second.closed,true)
  assert.equal((await MatchCycle.findOne({cycle:1})).status,'complete')
  const all=await log()
  assert.deepEqual(all.map(b=>b.seq),Array.from({length:all.length},(_,i)=>i+1))
  assert.equal(all.at(-1).cycle,2)
  const {body:{matches:[view]}}=await api.get('/api/matches').expect(200)
  assert.equal(view.id,'demo')
  assert.equal(view.simulated,true)
  assert.equal(view.head,all.length)
  assert.equal(view.startSeq,ball.seq+1)
  assert.equal(view.previous.endSeq,ball.seq)
  assert.equal(view.scorecard[0].runs,all.at(-1).total)
  assert.equal(JSON.stringify(view).includes('seed'),false)
})
test('exclusive since history across cycles, all rows in order and validation',async()=>{
  const rows=await log()
  const {body}=await api.get(base+'/balls?since=2').expect(200)
  assert.deepEqual(Object.keys(body),['balls'])
  assert.deepEqual(body.balls.map(b=>b.seq),rows.slice(2).map(b=>b.seq))
  assert.ok(body.balls.every(b=>b.type==='ball'&&Number.isSafeInteger(b.seq)))
  await api.get(base+'/balls?since='+rows.length).expect(200,{balls:[]})
  await api.get(base+'/balls?since=99999').expect(409)
  for(const cursor of ['-1','1.2','x','1&since=2']) await api.get(base+'/balls?since='+cursor).expect(400)
  await api.get('/api/matches/missing/balls').expect(404)
})
async function runBackend(){
  child=spawn(process.execPath,['src/main.js'],{
    env:{...process.env,MONGODB_URI:uri,GEMINI_API_KEY:'',JWT_SECRET:config.secret,PORT:'0'},windowsHide:true
  })
  const [startup]=await Promise.race([
    once(child.stdout,'data',{signal:AbortSignal.timeout(20000)}),
    once(child,'exit').then(()=>{throw Error('Backend exited before listening')})
  ])
  return startup.toString().trim().split(':').at(-1)
}
test('no-viewer cadence, real process restart and durable replay',async()=>{
  const initial=await log()
  await runBackend()
  await sleep(7200)
  await stopBackend()
  const persisted=await log()
  const fresh=persisted.slice(initial.length)
  assert.ok(fresh.length>=4)
  const gaps=fresh.slice(1).map((row,i)=>row.at-fresh[i].at)
  console.log('No-viewer gaps in ms:',gaps)
  assert.ok(gaps.every(ms=>ms>0&&ms<=3000))
  const port=await runBackend()
  const socket=new WebSocket('ws://127.0.0.1:'+port+'/ws?matchId=demo&since='+initial.length)
  const received=[]
  socket.on('message',raw=>{
    const frame=JSON.parse(raw)
    if(frame.type==='ball') received.push(frame.seq)
  })
  await once(socket,'open')
  await sleep(3000)
  socket.close()
  await once(socket,'close')
  assert.ok(received.length>fresh.length)
  assert.deepEqual(received,received.map((_,i)=>initial.length+1+i))
  await stopBackend()
  const after=await log()
  assert.deepEqual(after.slice(0,persisted.length),persisted)
  assert.equal(after[persisted.length].seq,persisted.length+1)
  assert.equal((await Match.findById('demo')).head,after.length)
  const replay=await api.get(base+'/balls?since='+initial.length).expect(200)
  assert.deepEqual(replay.body.balls.map(b=>b.seq),after.slice(initial.length).map(b=>b.seq))
})
