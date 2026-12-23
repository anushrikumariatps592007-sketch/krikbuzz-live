import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import request from 'supertest'
import {initialize,advance} from '../../src/simulator/runner.js'
import {Match,Innings} from '../../src/models/cricket.js'
import {settings} from '../../src/config/settings.js'
import {createApp} from '../../src/app.js'
import {summarize} from '../../src/services/summary.js'
import {usage} from '../../src/services/ai.js'

test('summary uses closed innings only, rejects inventions and caches validated text',async()=>{
  const db=await MongoMemoryReplSet.create({replSet:{count:1}})
  try{
    await mongoose.connect(db.getUri('recaps'))
    await initialize(1)
    const config=settings(true),live=process.env.LIVE_RECAP==='1'
    let calls=0
    const app=request(createApp({...config,generate:async(lane,prompt,rows,schema)=>{
      calls++
      return live?config.generate(lane,prompt,rows,schema):rows.map(row=>row[0])
    }}))
    const path='/api/matches/demo/summary?cycle=1&innings=1'
    await app.get(path).expect(404)
    while((await Match.findById('demo')).innings===1)await advance(0)
    const s=await Innings.findOne({innings:1}).lean()
    await assert.rejects(summarize(s,{generate:async()=>['rain','100','win']}))
    const t=Date.now()
    const first=await app.get(path).expect(200)
    if(live)console.log('Live recap',Date.now()-t,usage,first.body.lines)
    assert.equal(first.body.lines.length,3)
    await app.get(path).expect(200,first.body)
    assert.equal(calls,1)
  }finally{await mongoose.disconnect();await db.stop()}
})
