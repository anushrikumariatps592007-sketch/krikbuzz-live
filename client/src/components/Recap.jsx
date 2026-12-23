import {useEffect,useState} from 'react'
import {api} from '../services/api'

export function Recap({cycle,innings}){
  const [lines,set]=useState(null)
  const [retry,refresh]=useState(0)
  useEffect(()=>{
    const c=new AbortController()
    set(null)
    api('matches/demo/summary?cycle='+cycle+'&innings='+innings,{signal:AbortSignal.any([c.signal,AbortSignal.timeout(30000)])})
      .then(r=>{if(!c.signal.aborted)set(r.lines)})
      .catch(()=>{if(!c.signal.aborted)set([])})
    return ()=>c.abort()
  },[cycle,innings,retry])
  return <section className="panel p-4 my-4" aria-live="polite">
    <h3 className="kicker">AI recap · Match {cycle} · Innings {innings}</h3>
    {!lines?<p>Loading innings highlights…</p>:lines.length?<ol className="list-decimal pl-5">{lines.map(l=><li key={l}>{l}</li>)}</ol>:
      <p>AI recap unavailable. <button className="text-link" onClick={()=>refresh(retry+1)}>Retry</button></p>}
  </section>
}
