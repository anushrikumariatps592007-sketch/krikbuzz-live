import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseEvent,liveView,fetchView,retryDelay} from '../../../client/src/services/live.js'
import {teams,newInnings,score,scorecard} from '../../src/simulator/cricket.js'

function fixture(){
  const cycle={matchId:'demo',cycle:1,teams,firstBat:teams[0].id,oversLimit:20}
  let state=newInnings(cycle,1)
  const view={id:'demo',cycle:1,innings:1,startSeq:1,head:0,scorecard:[scorecard(state)],history:[],lastBalls:[]}
  const frames=[]
  for(let seq=1;seq<=10;seq++){
    const next=score(state,{bat:seq%2},seq,new Date())
    state=next.state
    frames.push(parseEvent(JSON.stringify({type:'ball',...next.ball,card:scorecard(state)})))
  }
  return {view,frames}
}

test('live update projects exactly one card and ignores overlap',()=>{
  const {view,frames}=fixture()
  const applied=liveView(view,frames[0])
  assert.equal(applied.head,1)
  assert.equal(applied.scorecard[0].runs,1)
  assert.equal(applied.history.length,1)
  assert.equal(applied.history[0].card,undefined)
  assert.equal(liveView(applied,frames[0]),applied)
  assert.equal(liveView(applied,frames[2]),null)
  assert.equal(liveView(applied,{...frames[1],endsInnings:true}),null)
  assert.equal(liveView(applied,{...frames[1],card:undefined}),null)
  assert.throws(()=>liveView(view,{...frames[0],card:frames[2].card}))
})
test('invalid messages and progress markers cannot forge a ball cursor',()=>{
  const {frames}=fixture()
  const decode=change=>parseEvent(JSON.stringify({...frames[0],...change}))
  for(const change of [{seq:0},{seq:2.5},{seq:'1'},{matchId:'other'},{score:null},{at:'invalid'}]) {
    assert.throws(()=>decode(change))
  }
  assert.equal(decode({type:'somethingElse'}),null)
  assert.throws(()=>decode({type:'sync',head:-1,phase:'live'}))
  assert.throws(()=>parseEvent('malformed'))
})
test('REST repair requests exclusive cursor and rejects history beyond snapshot fence',async()=>{
  const {view,frames}=fixture()
  const before=liveView(view,frames[0])
  const calls=[]
  const read=async route=>{
    calls.push(route)
    if(route==='matches') return {matches:[{...view,head:9,lastBalls:frames.slice(3,9),scorecard:[frames[8].card]}]}
    return {balls:frames.slice(1)}
  }
  const next=await fetchView(read,before,[frames[8]])
  assert.deepEqual(calls,['matches','matches/demo/balls?since=1'])
  assert.equal(next.head,9)
  assert.deepEqual(next.history.map(b=>b.seq),[1,2,3,4,5,6,7,8,9])
})
test('retry delay grows exponentially with jitter up to thirty seconds',()=>{
  for(const attempt of [0,1,2,3,4,5,6,7,1000]){
    const max=Math.min(30000,500*2**attempt)
    const delay=retryDelay(attempt)
    assert.ok(delay>=max/2 && delay<=max)
  }
})
