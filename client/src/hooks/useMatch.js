import {useEffect,useState,useCallback} from 'react'
import {api} from '../services/api'

import {mergeHistory} from '../services/history.js'

export function useMatch(){
  const [state,set]=useState({})
  const [attempt,retry]=useState(0)
  const reload=useCallback(()=>retry(value=>value+1),[])
  useEffect(()=>{
    let current, timer
    const controller=new AbortController()
    const read=path=>api(path,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])})
    async function poll(){
      try {
        const {matches}=await read('matches')
        const view=matches.find(m=>m.id==='demo')
        if(!view) throw Error('Waiting for demo')
        const since=current?.cycle===view.cycle?current.head:view.startSeq-1
        let incoming=[]
        if(view.head>since) {
          incoming=view.lastBalls[0]?.seq<=since+1
            ? view.lastBalls
            : (await read('matches/demo/balls?since='+since)).balls
        }
        current=mergeHistory(view,current,incoming)
        if(!controller.signal.aborted) set({data:current})
      } catch {
        if(!controller.signal.aborted) set(old=>({...old,error:'Reconnecting…'}))
      } finally {
        if(!controller.signal.aborted) timer=setTimeout(poll,1000)
      }
    }
    poll()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[attempt])
  return {...state,reload}
}
