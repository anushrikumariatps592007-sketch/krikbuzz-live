import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mergeHistory} from '../../../client/src/services/history.js'

const view={id:'demo',cycle:4,startSeq:101,head:103}
const ball=(seq,cycle=4)=>({matchId:'demo',cycle,seq})
const initial=mergeHistory(view,null,[ball(101),ball(102),ball(103)])

test('client merges overlapping polls only through the snapshot head',()=>{
  const updated=mergeHistory({...view,head:105},initial,[ball(102),ball(103),ball(104),ball(105),ball(106)])
  assert.deepEqual(updated.history.map(b=>b.seq),[101,102,103,104,105])
  assert.equal(initial.history.length,3)
})
test('client rejects gaps and wrong match, resets view at next cycle',()=>{
  const next={...view,head:105}
  assert.throws(()=>mergeHistory(next,initial,[ball(105)]))
  assert.throws(()=>mergeHistory(next,initial,[ball(104)]))
  assert.throws(()=>mergeHistory(next,initial,[{...ball(104),matchId:'unknown'},ball(105)]))
  assert.deepEqual(mergeHistory({...next,cycle:5,startSeq:105},initial,[ball(105,5)]).history,[ball(105,5)])
})
