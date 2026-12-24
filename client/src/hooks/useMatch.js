import {useEffect,useState,useCallback,useRef} from 'react'
import {api} from '../services/api'
import {parseEvent,liveView,fetchView,retryDelay} from '../services/live.js'
import {restoreMatch,saveMatch} from '../services/matchCache.js'

export function useMatch(onBoard,onSync){
  const [state,set]=useState({connection:'Connecting'})
  const restart=useRef(null)
  const reload=useCallback(()=>restart.current?.(),[])

  useEffect(()=>{
    let disposed=false,current,session,timer,attempt=0
    function status(connection){
      if(!disposed) set({data:current,connection})
    }
    function cancel(){
      clearTimeout(timer)
      session?.abort()
    }
    const MAX_RETRIES=6
    function recover(){
      cancel()
      if(disposed) return
      if(!navigator.onLine) return status('Offline')
      if(attempt>=MAX_RETRIES){
        // Stop hammering a downed backend; keep last verified public scorecard visible.
        return status(current?'Offline':'Reconnecting')
      }
      status('Reconnecting')
      timer=setTimeout(connect,retryDelay(attempt++))
    }
    async function connect(forceSnapshot=false){
      cancel()
      if(disposed) return
      if(!navigator.onLine) return status('Offline')
      const controller=new AbortController()
      session=controller
      const {signal}=controller
      const read=path=>api(path,{signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])})
      const active=()=>!disposed&&!signal.aborted
      const fail=()=>{if(active()) recover()}
      let synced=false
      function apply(view){
        if(!active()) return
        current=view
        void saveMatch(view)
        status(synced?'Live':'Reconnecting')
      }
      try {
        if(!current || forceSnapshot || attempt>=3){
          const view=await fetchView(read,current)
          if(!active()) return
          apply(view)
        }
        const url=new URL('/ws',location.href)
        url.protocol=location.protocol==='https:'?'wss:':'ws:'
        url.searchParams.set('matchId',current.id)
        url.searchParams.set('since',current.head)
        const ws=new WebSocket(url)
        let lastMessage=Date.now(),lastAdvance=lastMessage,stable,waiting=0
        const watchdog=setInterval(()=>{
          if(Date.now()-lastMessage>30000 || (synced && Date.now()-lastAdvance>9000)) fail()
        },2000)
        signal.addEventListener('abort',()=>{
          clearInterval(watchdog)
          clearTimeout(stable)
          ws.onclose=ws.onmessage=ws.onerror=null
          if(ws.readyState===WebSocket.CONNECTING)ws.onopen=()=>ws.close()
          else ws.close()
        },{once:true})
        ws.onclose=ws.onerror=fail
        let chain=Promise.resolve()
        const replay=[]
        let cursor=current.head
        async function receive(raw){
          if(!active()) return
          const event=parseEvent(raw)
          if(!event) return
          if(event.type==='commentary'){
            window.dispatchEvent(new CustomEvent('match-commentary',{detail:event.line}))
            return
          }
          if(event.type==='chat'){
            window.dispatchEvent(new CustomEvent('match-chat',{detail:event.message}))
            return
          }
          if(event.type==='leaderboard'){onBoard(event);return}
          if(event.type==='sync'){
            if(!synced && (cursor!==event.head || replay.length || current.stalled)){
              apply(await fetchView(read,current,replay))
              replay.length=0
            } else if(event.head>current.head) {
              apply(await fetchView(read,current))
            }
            if(!active()) return
            if(!synced){
              synced=true
              onSync()
              lastAdvance=Date.now()
              stable=setTimeout(()=>{attempt=0},10000)
            }
            status('Live')
            return
          }
          if(!synced){
            if(event.seq<=cursor) return
            if(event.seq!==cursor+1) throw Error('Replay gap')
            cursor=event.seq
            if(replay.length && replay[0].cycle!==event.cycle) replay.length=0
            replay.push(event)
            return
          }
          const next=liveView(current,event)
          if(next===current) return
          if(!next) status('Reconnecting')
          apply(next || await fetchView(read,current,[event]))
          lastAdvance=Date.now()
        }
        ws.onmessage=({data})=>{
          lastMessage=Date.now()
          if(++waiting>1000) return fail()
          // Serialize deliveries even if REST gap repair is awaiting I/O.
          chain=chain.then(()=>receive(data)).catch(fail).finally(()=>{waiting--})
        }
      } catch {fail()}
    }
    function refresh(){attempt=0;status('Reconnecting');void connect(true)}
    function online(){attempt=0;recover()}
    const offline=()=>recover()
    restart.current=refresh
    window.addEventListener('offline',offline)
    window.addEventListener('online',online)
    void restoreMatch().then(view=>{
      if(disposed||session) return
      current=view
      if(view) status('Reconnecting')
      void connect()
    })
    return ()=>{
      disposed=true
      cancel()
      restart.current=null
      window.removeEventListener('offline',offline)
      window.removeEventListener('online',online)
    }
  },[onBoard,onSync])
  return {...state,reload}
}
