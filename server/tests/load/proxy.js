// Additional local smoke through the dev proxy. The primary timing harness
// uses a commit callback. This smoke includes DB work from the saved ball time.
import {WebSocket} from 'ws'
import {writeFile,mkdir} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'

const origin='http://localhost:5173'
const read=async path=>{
  const response=await fetch(origin+'/api/matches'+path,{signal:AbortSignal.timeout(5000)})
  assert.equal(response.status,200)
  return response.json()
}
const snapshot=async()=> (await read('')).matches.find(m=>m.id==='demo')
const cursor=(await snapshot()).head
const fans=Array.from({length:50},()=>({trace:[]}))
const problems=[]
let ended=false
try {
  await Promise.all(fans.map((fan,index)=>new Promise((resolve,reject)=>{
    const socket=new WebSocket('ws://localhost:5173/ws?matchId=demo&since='+cursor,{origin,handshakeTimeout:10000})
    fan.socket=socket
    const timeout=setTimeout(()=>reject(Error('Sync timeout')),15000)
    socket.on('message',raw=>{
      const received=Date.now()
      const event=JSON.parse(raw)
      if(event.type==='ball'){
        fan.trace.push({seq:event.seq,elapsed:received-Date.parse(event.at)})
      }
      if(event.type==='sync'){
        clearTimeout(timeout)
        resolve()
      }
    })
    socket.on('error',error=>{problems.push(error.message);reject(error)})
    socket.on('close',()=>{if(!ended) problems.push('Connection closed '+index)})
  })))
  const start=(await snapshot()).head
  await sleep(60000)
  const end=(await snapshot()).head
  await sleep(1100)
  ended=true
  const expected=(await read('/demo/balls?since='+start)).balls.filter(b=>b.seq<=end).map(b=>b.seq)
  assert.deepEqual(problems,[])
  assert.ok(expected.length>0)
  assert.equal(expected.length,end-start)
  const times=[]
  for(const fan of fans){
    const frames=fan.trace.filter(f=>f.seq>start&&f.seq<=end)
    assert.deepEqual(frames.map(f=>f.seq),expected)
    times.push(...frames.map(f=>f.elapsed))
  }
  times.sort((a,b)=>a-b)
  const result={via:'Vite localhost:5173',clients:50,fromExclusive:start,toInclusive:end,
    durationSeconds:60,committed:expected.length,received:times.length,
    allMatchREST:true,metric:'ball.at to raw message receipt, wall-clock milliseconds',
    min:times[0],p95:times[Math.ceil(times.length*.95)-1],max:times.at(-1)}
  console.log(result)
  assert.ok(result.min>=0&&result.max<=1000)
  const dir=new URL('../../../docs/evidence/',import.meta.url)
  await mkdir(dir,{recursive:true})
  await writeFile(new URL('ws-proxy.json',dir),JSON.stringify(result,null,2)+'\n')
} finally {
  ended=true
  for(const fan of fans) fan.socket?.terminate()
}
