import {test} from 'node:test'
import assert from 'node:assert/strict'
import {teams,score,overs,rate,result,newInnings,draw,scorecard} from '../../src/simulator/cricket.js'

const cycle={matchId:'demo',cycle:1,teams,firstBat:'DEL',oversLimit:20}
const fresh=()=>newInnings(cycle,1)
function play(s,events) {
  events.forEach((event,i)=>{s=score(s,typeof event==='number'?{bat:event}:event,i+1,new Date()).state})
  return s
}
const wicket={dismissal:'bowled'}
test('dot, wide, no-ball and every scoring stroke reconcile',()=>{
  const s=play(fresh(),[0,{wide:true},{noBall:true,bat:2},1,2,3,4,6])
  assert.deepEqual([s.runs,s.legal,s.extras,s.wides,s.noBalls],[20,6,2,1,1])
  const rows=scorecard(s)
  assert.equal(rows.overs,'1.0')
  assert.equal(rows.runRate,20)
  assert.equal(rows.bowlers[0].economy,20)
  assert.equal(rows.bowlers[0].attempts,8)
  assert.equal(rows.batters.reduce((n,b)=>n+b.runs,0),18)
  assert.equal(rows.batters.reduce((n,b)=>n+b.faced,0),7)
  assert.equal(rows.batters[0].fours,1)
  assert.equal(rows.batters[0].sixes,1)
})
test('base-six overs, rates and scoreless start',()=>{
  assert.equal(overs(17),'2.5')
  assert.equal(rate(34,17),12)
  assert.equal(rate(4,3,100),133.33)
  assert.equal(rate(1,0),null)
})
test('strike after penalties, odd bat runs, sixth ball and over-end wicket',()=>{
  const s=play(fresh(),[0,0,0,0,0,{wide:true}])
  assert.equal(overs(s.legal),'0.5')
  assert.equal(play(s,[1]).striker,0)
  assert.equal(play(s,[0]).striker,1)
  assert.equal(play(s,[wicket]).partner,2)
  assert.equal(play(s,[wicket]).bowlers[0].wickets,1)
  assert.equal(play(s,[wicket]).bowler,1)
  assert.equal(play(s,[{noBall:true,bat:1}]).striker,1)
})
test('free hit survives wide, disallows dismissal and expires on legal ball',()=>{
  const s=play(fresh(),[{noBall:true},{wide:true}])
  assert.equal(s.freeHit,true)
  assert.throws(()=>play(s,[wicket]))
  assert.throws(()=>play(s,[{wide:true,noBall:true}]))
  assert.equal(play(s,[0,wicket]).wickets,1)
})
test('ten down ends innings and stops further scoring',()=>{
  const s=play(fresh(),Array(10).fill(wicket))
  assert.equal(s.closed,true)
  assert.equal(s.next,11)
  assert.throws(()=>play(s,[0]))
})
test('winning wide, winning six, tie and run margin',()=>{
  const chase=target=>newInnings(cycle,2,target)
  const wide=play(chase(1),[{wide:true}])
  assert.equal(wide.legal,0)
  assert.deepEqual(result(wide),{winner:'MUM',margin:10,unit:'wickets'})
  assert.equal(play(chase(2),[6]).runs,6)
  assert.equal(result(play(chase(1),Array(120).fill(0))).unit,'tie')
  assert.deepEqual(result(play(chase(2),Array(120).fill(0))),{winner:'DEL',margin:1,unit:'runs'})
})
test('100 seeded innings preserve batting, bowling and legal totals',()=>{
  for(let i=0;i<100;i++){
    let s=fresh()
    for(let seq=1;!s.closed;seq++){
      assert.ok(seq<250)
      const out=draw(String(i),seq,s.freeHit)
      s=score(s,out,seq,new Date()).state
      assert.equal(s.runs,s.batters.reduce((n,b)=>n+b.runs,s.extras))
      assert.equal(s.runs,s.bowlers.reduce((n,b)=>n+b.conceded,0))
      assert.equal(s.wickets,s.bowlers.reduce((n,b)=>n+b.wickets,0))
      assert.equal(s.legal,s.bowlers.reduce((n,b)=>n+b.legal,0))
      assert.ok(s.bowlers.every(b=>b.legal<=24))
    }
  }
})
