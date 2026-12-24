import {startCommentary,Commentary,work} from '../../src/services/commentary.js'
import {PerformanceObserver} from 'node:perf_hooks'
import {initChat} from '../../src/models/Chat.js'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {mkdir,writeFile} from 'node:fs/promises'
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads'
import mongoose from 'mongoose'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import WebSocket from 'ws'
import {bridge} from '../../src/websocket/bus.js'
import {attachHub} from '../../src/websocket/hub.js'
import {Prediction} from '../../src/models/Prediction.js'
import {rankings} from '../../src/services/predictions.js'
import {initialize,startSimulator} from '../../src/simulator/runner.js'
import {Ball} from '../../src/models/cricket.js'
import {settings} from '../../src/config/settings.js'
import {createApp} from '../../src/app.js'

import {User} from '../../src/models/User.js'
import {session} from '../../src/services/auth.js'
const mixed=process.env.MIXED==='1'
const count=50
const clock=()=>process.hrtime.bigint()
const ms=(end,start)=>Number(end-start)/1e6

// Independent timers distinguish stalled processes from slow database commits.
let prior=clock(),maxTimerGap=0
setInterval(()=>{
  const now=clock()
  maxTimerGap=Math.max(maxTimerGap,ms(now,prior))
  prior=now
},100).unref()

// Separate event loop for receipt. Both threads share one monotonic clock.
if(!isMainThread) {
  const traces=Array.from({length:count},()=>[])
  let updates=0
  const chats=traces.map(()=>new Set())
  const errors=[], boards=traces.map(()=>0)
  let ready=0,finished=false
  const sockets=traces.map((trace,index)=>{
    const ws=new WebSocket(index%2 && workerData.peerUrl || workerData.url)
    let synced=false
    ws.on('message',data=>{
      const at=clock()
      const frame=JSON.parse(data)
      if(frame.type==='commentary'){
        if('seq' in frame)errors.push('Bad commentary cursor')
        updates++
      }
      if(frame.type==='chat'){
        if('seq' in frame||chats[index].has(frame.message.number))errors.push('Invalid chat')
        chats[index].add(frame.message.number)
      }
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
    parentPort.postMessage({updates,chatCounts:chats.map(c=>c.size),traces,errors,boards,workerGap:maxTimerGap})
  })
} else {
  const mongo=await MongoMemoryReplSet.create({replSet:{count:1},instanceOpts:[{launchTimeout:60000}]})
  const server=createServer()
  const config=settings(true)
  const redis=process.env.TEST_REDIS_URL
  const channel='test-'+process.pid
  const hub=bridge(attachHub(server,config),redis,channel)
  let peer,peerUrl
  const commits=new Map()
  let stopQueue,simulator,worker
  try {
    await mongoose.connect(mongo.getUri('load'))
    if(redis){
      if(!await hub.ready)throw Error('Redis unavailable')
      peer=new Worker(new URL('./peer.js',import.meta.url),{workerData:{uri:mongo.getUri('load'),redis,channel}})
      const [port]=await once(peer,'message',{signal:AbortSignal.timeout(15000)})
      peerUrl='ws://127.0.0.1:'+port+'/ws?matchId=demo&since=0'
    }
    const fans=mixed?(await User.insertMany(Array.from({length:count},(_,i)=>({
      name:'Load '+i,email:i+'@example.test',passwordHash:'disabled'
    })))):[]
    await initChat()
    let asks=0,renewals=0,unauthorized=0
    const previousTokens=new Map()
    let sent=0,disconnects=0,maxGcMs=0,peakRss=0
    mongoose.connection.on('disconnected',()=>disconnects++)
    new PerformanceObserver(list=>{
      for(const e of list.getEntries())maxGcMs=Math.max(maxGcMs,e.duration)
    }).observe({entryTypes:['gc']})
    const cpu=process.cpuUsage()
    let api,submitted=0,reads=0
    const tasks=[],failures=[]
    async function exercise({cycle,innings,over}){
      // Fixture setup predates the timed interval. Refresh before each batch
      // without changing production expiry or retrying failed requests.
      await Promise.all(fans.map(async(user,i)=>{
        const token=session(user,config).token
        if(previousTokens.has(i)&&previousTokens.get(i)!==token)renewals++
        previousTokens.set(i,token)
        const response=await fetch(api+'/predictions',{method:'POST',
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','If-Match':'"'+cycle+'"'},
          body:JSON.stringify({innings,over,bucket:['0-5','6-10','11+'][i%3]})})
        await response.json()
        if(response.status===401)unauthorized++
        if(response.status!==201) throw Error('Pick '+response.status)
        submitted++
        if(i===1){
          const result=await fetch(api+'/ask',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({question:'Current score?'})})
          if(!result.ok||!(await result.json()).answer.includes('after'))throw Error('Ask failed')
          asks++
        }
        if(i%10===0){
          const chat=await fetch(api+'/chat',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify({text:'Over '+over+' fan '+i})})
          if(chat.status!==201)throw Error('Chat '+chat.status)
          await chat.json()
          sent++
        }
        const board=await (await fetch(api+'/leaderboard')).json()
        if(!Array.isArray(board.leaderboard)) throw Error('Read failed')
        reads++
      }))
    }
    let previous=''
    if(mixed) await initialize(10)
    simulator=await startSimulator((ball,time)=>{
      peakRss=Math.max(peakRss,process.memoryUsage.rss())
      commits.set(ball.seq,time)
      hub.publish(ball)
      if(mixed && api && ball.open && JSON.stringify(ball.open)!==previous && ball.delivery<4){
        previous=JSON.stringify(ball.open)
        tasks.push(exercise(ball.open).catch(e=>failures.push(e.message)))
      }
    })
    config.generate=async(lane,system,input)=>{
      await sleep(100)
      return lane==='ask'?{key:'score',answer:input.facts.score}:input.map(f=>({seq:f.seq,text:f.bowler+' to '+f.striker+', '+f.outcome+'.'}))
    }
    if(mixed)stopQueue=await startCommentary({...config,batchMs:5000,fillMs:0},hub.publishCommentary)
    server.on('request',createApp({...config,publishChat:hub.publishChat,moderate:async()=>true},simulator))
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const url='ws://127.0.0.1:'+server.address().port+'/ws?matchId=demo&since=0'
    worker=new Worker(new URL(import.meta.url),{workerData:{url,peerUrl}})
    const [ready]=await once(worker,'message',{signal:AbortSignal.timeout(20000)})
    if(ready!=='ready') throw Error('Client startup failed')
    const start=clock(), startedAt=new Date().toISOString()
    const from=Math.max(...commits.keys())
    const duration=Number(process.env.LOAD_SECONDS||600)
    if(!Number.isFinite(duration)||duration<5) throw Error('Invalid duration')
    console.log('50 synchronized clients. Starting at',from,startedAt)
    api='http://127.0.0.1:'+server.address().port+'/api/matches/demo'
    maxTimerGap=0
    prior=clock()
    await sleep(duration*1000)
    await simulator.stop()
    const elapsedMs=ms(clock(),start)
    const measuredTimerGap=maxTimerGap
    await stopQueue?.()
    if(mixed)await work('demo',config,hub.publishCommentary)
    const readyLines=await Commentary.countDocuments({state:'ready'})
    await sleep(1100)
    const reply=once(worker,'message',{signal:AbortSignal.timeout(5000)})
    worker.postMessage('finish')
    const [{updates,chatCounts,traces,errors,boards,workerGap}]=await reply
    await Promise.all(tasks)
    errors.push(...failures)
    if(mixed&&(!asks||!renewals||unauthorized||!updates||readyLines!==commits.size))errors.push('M6 incomplete')
    if(mixed&&(!sent||chatCounts.some(n=>n!==sent)))errors.push('Chat count mismatch')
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
    const intervals=rows.map(row=>ms(commits.get(row.seq),commits.get(row.seq-1)))
    const maxCommitIntervalMs=intervals.length?Math.max(...intervals):null
    const sampleComplete=duration<600 || (rows.length>=200 && elapsedMs>=600000)
    let checked=0
    if(mixed){
      const balls=await Ball.find().lean()
      for(const cycle of new Set(balls.map(b=>b.cycle))){
        const totals=new Map()
        for(const p of await Prediction.find({cycle}).lean()){
          const attempts=balls.filter(b=>b.cycle===cycle&&b.innings===p.innings&&b.over===p.over)
          const closed=attempts.some(b=>b.endsInnings)||attempts.filter(b=>b.legal).length===6
          if(!closed){
            const ended=balls.some(b=>b.cycle===cycle&&b.innings===p.innings&&b.endsInnings)
            if(p.state!==(ended?'void':'pending'))errors.push('Window mismatch')
            continue
          }
          const runs=attempts.reduce((n,b)=>n+b.total,0)
          const delta=Math.abs(['0-5','6-10','11+'].indexOf(p.bucket)-(runs<6?0:runs<11?1:2))
          const pts=[10,3,0][delta]
          if(p.actual!==runs||p.points!==pts||p.state!=='settled') errors.push('Settlement mismatch')
          const id=String(p.userId)
          totals.set(id,(totals.get(id)||0)+pts)
          checked++
        }
        const expected=[...totals].sort(([a,x],[b,y])=>y-x||a.localeCompare(b))
        const {leaderboard}=await rankings('demo',cycle)
        if(expected.length!==leaderboard.length||expected.some(([id,n],i)=>String(leaderboard[i].userId)!==id||leaderboard[i].points!==n||leaderboard[i].rank!==i+1))errors.push('Rank mismatch')
      }
    }
    const pass=maxCommitIntervalMs<=3000&&sampleComplete&&rows.length>0&&contiguous&&latencies.length===rows.length*count&&
      !(missing+duplicates+inversions+unexpected+late+negative+errors.length)
    let forwarded
    if(peer){
      peer.postMessage('stats')
      ;[forwarded]=await once(peer,'message',{signal:AbortSignal.timeout(5000)})
      if(!forwarded)throw Error('No Redis events')
    }
    const report={pass,forwarded,asks,updates,renewals,unauthorized,readyLines,sent,chatCounts,cpu:process.cpuUsage(cpu),peakRss,disconnects,maxGcMs,checked,workerGap,maxTimerGap:measuredTimerGap,...(mixed?{submitted,reads,boards}:{}),sampleComplete,maxCommitIntervalMs,startedAt,elapsedMs,clients:count,fromExclusive:from,toInclusive:rows.at(-1)?.seq,
      committed:rows.length,received:latencies.length,cycles:[...new Set(rows.map(b=>b.cycle))],
      contiguous,missing,duplicates,inversions,unexpected,late,negative,errors,
      minMs:latencies[0],medianMs:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99),
      maxMs:latencies.at(-1),worst,node:process.version,platform:process.platform}
    console.log(JSON.stringify(report))
    const dir=new URL(duration>=600?'../../../docs/evidence/':'../../.local/load/',import.meta.url)
    await mkdir(dir,{recursive:true})
    await writeFile(new URL(mixed?'chat-'+startedAt.replace(/\D/g,'')+'-summary.json':'ws-summary.json',dir),JSON.stringify(report,null,2)+'\n')
    await writeFile(new URL(mixed?'chat-'+startedAt.replace(/\D/g,'')+'-arrivals.csv':'ws-arrivals.csv',dir),csv.join('\n')+'\n')
    if(!pass) process.exitCode=1
  } finally {
    await peer?.terminate()
    await worker?.terminate()
    await stopQueue?.()
    await simulator?.stop()
    await hub.close()
    server.close()
    await mongoose.disconnect()
    await mongo.stop()
  }
}
