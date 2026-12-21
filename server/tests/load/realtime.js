import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {mkdir,writeFile} from 'node:fs/promises'
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads'
import mongoose from 'mongoose'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import WebSocket from 'ws'
import {attachHub} from '../../src/websocket/hub.js'
import {startSimulator} from '../../src/simulator/runner.js'
import {Ball} from '../../src/models/cricket.js'
import {settings} from '../../src/config/settings.js'
import {createApp} from '../../src/app.js'

import {User} from '../../src/models/User.js'
import {session} from '../../src/services/auth.js'
const mixed=process.env.MIXED==='1'
const count=50
const clock=()=>process.hrtime.bigint()
const ms=(end,start)=>Number(end-start)/1e6

// Separate event loop for receipt. Both threads share one monotonic clock.
if(!isMainThread) {
  const traces=Array.from({length:count},()=>[])
  const errors=[], boards=traces.map(()=>0)
  let ready=0,finished=false
  const sockets=traces.map((trace,index)=>{
    const ws=new WebSocket(workerData.url)
    let synced=false
    ws.on('message',data=>{
      const at=clock()
      const frame=JSON.parse(data)
      if(frame.type==='ball') {
        if(frame.matchId!=='demo'||!Number.isSafeInteger(frame.seq)) errors.push('Invalid frame '+index)
        trace.push({seq:frame.seq,at})
      } else if(frame.type==='leaderboard' && frame.leaderboard.length) {
        boards[index]++
        if('seq' in frame) errors.push('Leaderboard used ball cursor')
      } else if(frame.type==='sync'&&!synced) {
        synced=true
        if(++ready===count) parentPort.postMessage('ready')
      }
    })
    ws.on('error',e=>errors.push(e.message))
    ws.on('close',()=>{if(!finished) errors.push('Disconnected '+index)})
    return ws
  })
  parentPort.once('message',()=>{
    finished=true
    for(const ws of sockets) ws.close()
    parentPort.postMessage({traces,errors,boards})
  })
} else {
  const mongo=await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:[{launchTimeout:60000}]})
  const server=createServer()
  const config=settings(true)
  const hub=attachHub(server,config)
  const commits=new Map()
  let simulator,worker
  try {
    await mongoose.connect(mongo.getUri('load'))
    const tokens=mixed?(await User.insertMany(Array.from({length:count},(_,i)=>({
      name:'Load '+i,email:i+'@example.test',passwordHash:'disabled'
    })))).map(user=>session(user,config).token):[]
    let api,submitted=0,reads=0
    const tasks=[],failures=[]
    async function exercise({cycle,innings,over}){
      await Promise.all(tokens.map(async(token,i)=>{
        const response=await fetch(api+'/predictions',{method:'POST',
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','If-Match':'"'+cycle+'"'},
          body:JSON.stringify({innings,over,bucket:['0-5','6-10','11+'][i%3]})})
        await response.json()
        if(response.status!==201) throw Error('Pick '+response.status)
        submitted++
        const board=await (await fetch(api+'/leaderboard')).json()
        if(!Array.isArray(board.leaderboard)) throw Error('Read failed')
        reads++
      }))
    }
    let previous=''
    simulator=await startSimulator((ball,time)=>{
      commits.set(ball.seq,time)
      hub.publish(ball)
      if(mixed && api && ball.open && JSON.stringify(ball.open)!==previous && ball.delivery<4){
        previous=JSON.stringify(ball.open)
        tasks.push(exercise(ball.open).catch(e=>failures.push(e.message)))
      }
    })
    server.on('request',createApp(config,simulator))
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const url='ws://127.0.0.1:'+server.address().port+'/ws?matchId=demo&since=0'
    worker=new Worker(new URL(import.meta.url),{workerData:{url}})
    const [ready]=await once(worker,'message',{signal:AbortSignal.timeout(20000)})
    if(ready!=='ready') throw Error('Client startup failed')
    const start=clock(), startedAt=new Date().toISOString()
    const from=Math.max(...commits.keys())
    const duration=Number(process.env.LOAD_SECONDS||600)
    if(!Number.isFinite(duration)||duration<5) throw Error('Invalid duration')
    console.log('50 synchronized clients. Starting at',from,startedAt)
    api='http://127.0.0.1:'+server.address().port+'/api/matches/demo'
    await sleep(duration*1000)
    await simulator.stop()
    const elapsedMs=ms(clock(),start)
    await sleep(1100)
    const reply=once(worker,'message',{signal:AbortSignal.timeout(5000)})
    worker.postMessage('finish')
    const [{traces,errors,boards}]=await reply
    await Promise.all(tasks)
    errors.push(...failures)
    if(mixed && (!submitted || submitted!==reads || boards.some(n=>!n||n!==boards[0]))) errors.push('Mixed load incomplete')
    const rows=await Ball.find({matchId:'demo',seq:{$gt:from}}).sort({seq:1}).lean()
    const expected=new Set(rows.map(b=>b.seq))
    const latencies=[]
    const csv=['client,seq,commit_ms,receipt_ms,latency_ms']
    let missing=0,duplicates=0,inversions=0,unexpected=0,late=0,negative=0
    let worst=null
    for(const [client,trace] of traces.entries()) {
      const seen=new Set()
      let last=from
      for(const {seq,at} of trace) {
        if(seq<=from) continue
        if(!expected.has(seq)||!commits.has(seq)) {unexpected++;continue}
        if(seen.has(seq)) duplicates++
        if(seq<last) inversions++
        seen.add(seq)
        last=seq
        const commit=commits.get(seq)
        const latency=ms(at,commit)
        if(!worst||latency>worst.latency) worst={client,seq,latency}
        if(latency>1000) late++
        if(latency<0) negative++
        latencies.push(latency)
        csv.push([client,seq,ms(commit,start),ms(at,start),latency].join(','))
      }
      for(const seq of expected) if(!seen.has(seq)) missing++
    }
    latencies.sort((a,b)=>a-b)
    const percentile=p=>latencies[Math.ceil(latencies.length*p)-1]
    const contiguous=rows.every((b,i)=>b.seq===from+1+i)
    const intervals=rows.slice(1).map((row,i)=>ms(commits.get(row.seq),commits.get(rows[i].seq)))
    const maxCommitIntervalMs=intervals.length?Math.max(...intervals):null
    const sampleComplete=duration<600 || (rows.length>=200 && elapsedMs>=600000)
    const pass=sampleComplete&&rows.length>0&&contiguous&&latencies.length===rows.length*count&&
      !(missing+duplicates+inversions+unexpected+late+negative+errors.length)
    const report={pass,...(mixed?{submitted,reads,boards}:{}),sampleComplete,maxCommitIntervalMs,startedAt,elapsedMs,clients:count,fromExclusive:from,toInclusive:rows.at(-1)?.seq,
      committed:rows.length,received:latencies.length,cycles:[...new Set(rows.map(b=>b.cycle))],
      contiguous,missing,duplicates,inversions,unexpected,late,negative,errors,
      minMs:latencies[0],medianMs:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99),
      maxMs:latencies.at(-1),worst,node:process.version,platform:process.platform}
    console.log(JSON.stringify(report))
    const dir=new URL(duration>=600?'../../../docs/evidence/':'../../.local/load/',import.meta.url)
    await mkdir(dir,{recursive:true})
    await writeFile(new URL(mixed?'mixed-summary.json':'ws-summary.json',dir),JSON.stringify(report,null,2)+'\n')
    await writeFile(new URL(mixed?'mixed-arrivals.csv':'ws-arrivals.csv',dir),csv.join('\n')+'\n')
    if(!pass) process.exitCode=1
  } finally {
    await worker?.terminate()
    await simulator?.stop()
    await hub.close()
    server.close()
    await mongoose.disconnect()
    await mongo.stop()
  }
}
