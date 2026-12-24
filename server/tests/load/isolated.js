import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import mongoose from 'mongoose'
import {monitorEventLoopDelay} from 'node:perf_hooks'
import {setTimeout as sleep} from 'node:timers/promises'
import {startSimulator} from '../../src/simulator/runner.js'
const db=await MongoMemoryReplSet.create({replSet:{count:1}})
try{
  await mongoose.connect(db.getUri('isolated'))
  const lag=monitorEventLoopDelay()
  lag.enable()
  const cpu=process.cpuUsage(),times=[]
  const sim=await startSimulator(()=>times.push(performance.now()))
  await sleep(45000)
  await sim.stop()
  const gaps=times.slice(1).map((v,i)=>v-times[i])
  console.log({balls:times.length,maxMs:Math.max(...gaps),late:gaps.filter(t=>t>3000).length,cpu:process.cpuUsage(cpu),lagMs:lag.max/1e6})
  if(!gaps.length||Math.max(...gaps)>3000)process.exitCode=1
}finally{await mongoose.disconnect();await db.stop()}
