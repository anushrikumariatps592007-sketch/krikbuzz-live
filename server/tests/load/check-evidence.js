// Offline audit of the committed trace. No database, network or dependencies.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const dir=new URL('../../../docs/evidence/',import.meta.url)
const read=name=>readFileSync(new URL(name,dir),'utf8')
const sample=process.argv[2]??'ws'
assert.ok(['ws','mixed','mixed-queued'].includes(sample))
const report=JSON.parse(read(sample+'-summary.json'))
const lines=read(sample+'-arrivals.csv').trim().split(/\r?\n/).slice(1)
const last=new Map()
const commits=new Map()
const times=[]

for(const line of lines){
  const [client,seq,commit,receipt,latency]=line.split(',').map(Number)
  assert.ok(Number.isInteger(client)&&client>=0&&client<50)
  assert.equal(seq,(last.get(client)??report.fromExclusive)+1,'Non-contiguous client trace')
  last.set(client,seq)
  assert.equal(commit,commits.get(seq)??commit,'Inconsistent commit time')
  commits.set(seq,commit)
  const elapsed=receipt-commit
  assert.ok(Math.abs(elapsed-latency)<1e-6)
  times.push(elapsed)
}
assert.equal(last.size,50)
assert.ok([...last.values()].every(seq=>seq===report.toInclusive))
if(sample==='mixed-queued') assert.ok(report.elapsedMs>=135000 && commits.size>=45)
else assert.ok(report.elapsedMs>=600000 && commits.size>=200)
if(sample!=='ws'){
  assert.equal(report.boards.length,50)
  assert.ok(report.boards.every(n=>n>0 && n===report.boards[0]))
  assert.ok(report.submitted>0 && report.submitted===report.reads)
  const stamps=[...commits.values()]
  const gap=Math.max(...stamps.slice(1).map((t,i)=>t-stamps[i]))
  assert.ok(Math.abs(report.maxCommitIntervalMs-gap)<1e-6)
  console.log({maxGapMs:gap,cadenceWithin3s:gap<=3000})
  if(sample==='mixed-queued') assert.ok(gap<=3000)
}
assert.equal(commits.size,report.committed)
assert.equal(times.length,50*commits.size)
assert.equal(times.length,report.received)
assert.deepEqual(report.errors,[])
times.sort((a,b)=>a-b)
const p95=times[Math.ceil(times.length*.95)-1]
const max=times.at(-1)
assert.ok(Math.abs(p95-report.p95Ms)<1e-6)
assert.ok(Math.abs(max-report.maxMs)<1e-6)
assert.ok(times[0]>=0 && max<=1000)
console.log({clients:last.size,deliveries:commits.size,frames:times.length,p95Ms:p95,maxMs:max})
