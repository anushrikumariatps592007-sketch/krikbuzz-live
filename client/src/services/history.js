// Only publish a view when its history reaches the exact same committed head.
// An overlapping response may contain a newer ball. Leave it for the next poll.
export function mergeHistory(view,previous,received) {
  const history=previous?.cycle===view.cycle ? previous.history.slice() : []
  let expected=(history.at(-1)?.seq??(view.startSeq-1))+1
  for(const ball of received) {
    if(ball.seq<expected||ball.seq>view.head) continue
    if(ball.matchId!==view.id || ball.cycle!==view.cycle || ball.seq!==expected) {
      throw Error('Delivery gap')
    }
    history.push(ball)
    expected++
  }
  if(expected!==view.head+1) throw Error('Missing delivery')
  return {...view,history}
}
