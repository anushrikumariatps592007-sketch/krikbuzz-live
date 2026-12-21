// Offline audit of the committed trace. No database, network or dependencies.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const dir=new URL('../../../docs/evidence/',import.meta.url)
const read=name=>readFileSync(new URL(name,dir),'utf8')
const report=JSON.parse(read('ws-summary.json'))
const lines=read('ws-arrivals.csv').trim().split(/\r?\n/).slice(1)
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
assert.ok(report.elapsedMs>=600000 && commits.size>=200)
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
