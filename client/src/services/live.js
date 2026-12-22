import {mergeHistory} from './history.js'

export function parseEvent(raw){
  const event=JSON.parse(raw)
  if(event?.matchId!=='demo') throw Error('Unexpected room')
  if(event.type==='commentary'){
    const l=event.line
    return !('seq' in event)&&l?.matchId==='demo'&&Number.isSafeInteger(l.seq)&&Number.isSafeInteger(l.cycle)?event:null
  }
  if(event.type==='chat'){
    return Number.isSafeInteger(event.message?.number)&&typeof event.message.text==='string'&&
      typeof event.message.name==='string'&&!('seq' in event)?event:null
  }
  if(event.type==='sync'){
    if(!Number.isSafeInteger(event.head)||event.head<0||event.phase!=='live') throw Error('Invalid sync')
    return event
  }
  if(event.type==='leaderboard'){
    if(Number.isSafeInteger(event.version) && Number.isSafeInteger(event.cycle) &&
      Array.isArray(event.leaderboard) && !('seq' in event)) return event
    return null
  }
  if(event.type!=='ball') return null
  const counts=[event.seq,event.cycle,event.innings,event.over,event.delivery,event.total,
    event.score?.runs,event.score?.wickets,event.score?.legal]
  if(counts.some(n=>!Number.isSafeInteger(n)||n<0)||event.seq<1||event.cycle<1||
    ![1,2].includes(event.innings)||typeof event.legal!=='boolean'||
    typeof event.striker!=='string'||typeof event.bowler!=='string'||!Number.isFinite(Date.parse(event.at))) {
    throw Error('Invalid delivery')
  }
  return event
}

// A card comes from the exact committed transaction. When absent (history),
// or at an innings boundary, obtain a consistent snapshot instead.
export function liveView(current,event){
  if(event.seq<=current.head) return current
  const {card,open,...ball}=event
  if(event.seq!==current.head+1 || event.endsInnings || event.cycle!==current.cycle ||
    event.innings!==current.innings || !card) return null
  if(card.matchId!==current.id || card.innings!==event.innings || card.cycle!==event.cycle ||
    card.runs!==event.score.runs || card.wickets!==event.score.wickets || card.legal!==event.score.legal ||
    !Array.isArray(card.batters)||!Array.isArray(card.bowlers)) throw Error('Unverified scorecard')
  return mergeHistory({
    ...current,open,head:ball.seq,lastBallAt:ball.at,stalled:false,
    scorecard:[...current.scorecard.slice(0,-1),card],
    lastBalls:[...current.lastBalls,ball].slice(-6)
  },current,[ball])
}

export async function fetchView(read,current,received=[]){
  const {matches}=await read('matches')
  const view=matches.find(m=>m.id==='demo')
  if(!view) throw Error('Match unavailable')
  const previous=current?.cycle===view.cycle && current.startSeq===view.startSeq &&
    current.head<=view.head ? current : null
  const since=previous?.head??(view.startSeq-1)
  if(view.head===since) return mergeHistory(view,previous,[])
  try {
    return mergeHistory(view,previous,[...received,...view.lastBalls])
  } catch {
    // The snapshot may include additional commits beyond the sync marker.
    const {balls}=await read('matches/demo/balls?since='+since)
    return mergeHistory(view,previous,balls)
  }
}

export function retryDelay(attempt){
  const ceiling=Math.min(30000,500*2**Math.min(attempt,6))
  return Math.floor(ceiling*(0.5+Math.random()*0.5))
}
