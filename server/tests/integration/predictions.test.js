import {test,after,before} from 'node:test'
import assert from 'node:assert/strict'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import mongoose from 'mongoose'
import request from 'supertest'
import {settings} from '../../src/config/settings.js'
import {createApp} from '../../src/app.js'
import {User} from '../../src/models/User.js'
import {MatchCycle,Ball,Innings} from '../../src/models/cricket.js'
import {Prediction,buckets} from '../../src/models/Prediction.js'
import {points,settle,windowFor} from '../../src/services/predictions.js'
import {session} from '../../src/services/auth.js'
import {draw} from '../../src/simulator/cricket.js'
import {initialize,advance} from '../../src/simulator/runner.js'

const config=settings(true)
const api=request(createApp(config))
const path='/api/matches/demo/'
const pick={innings:1,over:1,bucket:'6-10'}
const submit=(i,fields={})=>api.post(path+'predictions').auth(tokens[i],{type:'bearer'}).send({...pick,...fields})
const board=async()=> (await api.get(path+'leaderboard').expect(200)).body
let mongo,tokens
before(async()=>{
  mongo=await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:[{launchTimeout:60000}]})
  await mongoose.connect(mongo.getUri('picks'))
  await initialize(2)
  tokens=(await User.insertMany(['fan','fan','fan','admin','fan'].map((role,i)=>({
    name:'Player '+i,email:i+'@example.test',role,passwordHash:'disabled'
  })))).map(user=>session(user,config).token)
})
after(async()=>{await mongoose.disconnect();await mongo?.stop()})

test('bucket boundaries and both first-attempt extras',()=>{
  for(const [total,expected] of [[0,[10,3,0]],[5,[10,3,0]],[6,[3,10,3]],[8,[3,10,3]],[10,[3,10,3]],[11,[0,3,10]]]){
    assert.deepEqual(buckets.map(bucket=>points(bucket,total)),expected)
  }
  const m={cycle:1,innings:1}
  for(const extraType of ['wide','noBall']){
    assert.equal(windowFor(m,{...m,over:1,legal:false,extraType},2).over,2)
  }
})
test('auth, role, invalid or spoofed input, wrong window and stale cycle',async()=>{
  await api.post(path+'predictions').send(pick).expect(401)
  await api.get(path+'predictions').expect(401)
  await submit(3).expect(403)
  for(const input of [{bucket:'5-9'},{userId:'admin'},{over:0},{innings:{$gt:0}},{points:10}]) await submit(0,input).expect(400)
  await submit(0,{over:2}).expect(409)
  await submit(0,{innings:2}).expect(409)
  await submit(0).set('If-Match','"2"').expect(409)
})
test('20 simultaneous picks commit once, race first wide, lock even at zero legal balls',async()=>{
  const requests=await Promise.all(Array.from({length:20},()=>submit(0)))
  assert.equal(requests.filter(r=>r.status===201).length,1)
  assert.equal(requests.filter(r=>r.status===409).length,19)
  await submit(1,{bucket:'0-5'}).expect(201)
  await submit(2,{bucket:'11+'}).expect(201)
  let i=0
  while(!draw(String(i),1,false).wide || !draw(String(i),2,false).noBall) i++
  await MatchCycle.updateOne({cycle:1},{seed:String(i)})
  const [ball,response]=await Promise.all([advance(0),submit(4)])
  assert.ok([201,409].includes(response.status))
  assert.equal(ball.extraType,'wide')
  await submit(4).expect(409)
  assert.equal((await advance(0)).extraType,'noBall')
  await submit(4).expect(409)
  await submit(0,{over:2}).expect(201)
  assert.deepEqual((await board()).leaderboard,[])
})
test('settlement includes both extras, remains idempotent, lifetime profile agrees and survives Mongo restart',async()=>{
  let ball
  do {ball=await advance(0)} while(ball.score.legal<6)
  await submit(1).expect(409)
  const total=(await Ball.find()).reduce((n,b)=>n+b.total,0)
  const snapshot=await board()
  assert.ok(snapshot.leaderboard.length>=3)
  assert.ok(!JSON.stringify(snapshot).includes('email'))
  const rows=await Prediction.find({over:1})
  for(const r of rows){
    assert.equal(r.actual,total)
    assert.equal(r.points,points(r.bucket,total))
    assert.equal(snapshot.leaderboard.find(f=>f.userId===String(r.userId)).points,r.points)
  }
  assert.deepEqual(snapshot.leaderboard,[...snapshot.leaderboard].sort((a,b)=>b.points-a.points||a.userId.localeCompare(b.userId)))
  await mongoose.connection.transaction(s=>settle(ball,s))
  await mongoose.disconnect()
  // Wait for stdio and process closure before reusing the same instance.
  const child=mongo.servers[0].instanceInfo.instance.mongodProcess
  const closed=new Promise(resolve=>child.once('close',resolve))
  await mongo.stop({doCleanup:false})
  await closed
  await mongo.start()
  await mongoose.connect(mongo.getUri('picks'))
  await initialize(2)
  assert.deepEqual(await board(),snapshot)
  const {body}=await api.get(path+'predictions').auth(tokens[0],{type:'bearer'}).expect(200)
  assert.equal(body.history.length,2)
  assert.equal(body.history[0].state,'pending')
  const pts=points('6-10',total)
  assert.deepEqual(body.stats,{points:pts,correct:Number(pts===10),settledCount:1,accuracy:pts===10?100:0})
})
test('partial chase settles, unstarted over void, rollover isolates points and rejects old header',async()=>{
  while(!(await advance(0)).endsInnings) {}
  await submit(0,{innings:2}).expect(201)
  await Innings.updateOne({innings:2},{target:1})
  const first=(await Ball.countDocuments())+1
  let i=0
  while(draw(String(i),first,false).bat!==0 || draw(String(i),first,false).noBall || draw(String(i),first+1,false).bat!==1) i++
  await MatchCycle.updateOne({cycle:1},{seed:String(i)})
  await advance(0)
  await submit(0,{innings:2,over:2}).expect(201)
  assert.equal((await advance(0)).endsCycle,true)
  assert.equal((await Prediction.findOne({innings:2,over:1})).actual,1)
  assert.equal((await Prediction.findOne({innings:2,over:2})).state,'void')
  assert.deepEqual(await board(),{cycle:2,version:0,leaderboard:[]})
  await submit(0).set('If-Match','"1"').expect(409)
  const clock=Date.now
  const fan=await User.findOne({email:'0@example.test'})
  const start=clock()
  try{
    Date.now=()=>start
    tokens[0]=session(fan,config).token
    Date.now=()=>start+1800000
    await submit(0).expect(401)
    tokens[0]=session(fan,config).token
    await submit(0).set('If-Match','"2"').expect(201)
    await submit(0).expect(409)
  }finally{Date.now=clock}
})
