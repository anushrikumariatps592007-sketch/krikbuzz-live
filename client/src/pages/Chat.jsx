import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {Send,MessagesSquare} from 'lucide-react'
import {useAuth} from '../context/Auth'
import {useLive,Loading} from '../context/Live'
import {api} from '../services/api'
import {initials} from './Arena'
import '../styles/chat.css'

const path='matches/demo/chat'
function useChat(connection){
  const [rows,set]=useState(null)
  const [failed,fail]=useState(false)
  const [version,retry]=useState(0)
  const cursor=useRef(null)
  useEffect(()=>{
    let active=true,reading=false
    const pending=new Map()
    function append(messages){
      if(!messages.length)return
      cursor.current=messages.at(-1).number
      set(old=>[...(old||[]),...messages].slice(-300))
    }
    async function recover(){
      if(reading)return
      reading=true
      fail(false)
      try{
        for(;;){
          const since=cursor.current
          const {messages}=await api(path+(since===null?'':'?since='+since))
          if(!active)return
          if(since===null){
            set(messages)
            cursor.current=messages.at(-1)?.number??0
          }else append(messages)
          if(messages.length<100)break
        }
        for(const n of pending.keys())if(n<=cursor.current)pending.delete(n)
        while(pending.has(cursor.current+1)){
          append([pending.get(cursor.current+1)])
          pending.delete(cursor.current)
        }
        if(pending.size)fail(true)
      }catch{if(active)fail(true)}
      finally{reading=false}
    }
    function receive({detail:m}){
      if(m.number<=cursor.current)return
      if(!reading&&cursor.current!==null&&m.number===cursor.current+1)append([m])
      else{
        pending.set(m.number,m)
        void recover()
      }
    }
    window.addEventListener('match-chat',receive)
    if(connection!=='Offline')void recover()
    return ()=>{active=false;window.removeEventListener('match-chat',receive)}
  },[connection,version])
  return {rows,failed,reload:()=>retry(n=>n+1)}
}

function Composer({live,reload}){
  const {token,logout}=useAuth()
  const [draft,edit]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,warn]=useState('')
  const key=useRef(null)
  async function submit(e){
    e.preventDefault()
    if(busy||!live||!draft.trim())return
    setBusy(true)
    warn('')
    key.current??=crypto.randomUUID()
    try{
      await api(path,{token,requestId:key.current,body:{text:draft.trim()}})
      edit('')
      key.current=null
    }catch(e){
      if(e.status===401)await logout()
      if(!e.status||e.status===409)reload()
      warn(e.status?e.message:'Connection lost. Check history or retry this message.')
    }finally{setBusy(false)}
  }
  const size=Array.from(draft).length
  return <form onSubmit={submit} className="composer">
    <div className="between"><label htmlFor="chat-input">Your message</label><span>{size}/300</span></div>
    <div className="between"><input id="chat-input" value={draft} readOnly={busy} placeholder="Share your take…"
      onChange={e=>{edit(e.target.value);key.current=null;warn('')}}/>
      <button className="btn" disabled={!live||busy||!draft.trim()||size>300}><Send size={16}/>{busy?'Checking…':'Send'}</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    <p>Public chat · AI checks messages before posting. Avoid sharing personal details.</p>
  </form>
}

export function Chat(){
  const {data,connection,live}=useLive()
  const {user}=useAuth()
  const {rows,failed,reload}=useChat(connection)
  const log=useRef()
  const pinned=useRef(true)
  const [unread,show]=useState(false)
  function bottom(){
    if(log.current)log.current.scrollTop=log.current.scrollHeight
    pinned.current=true
    show(false)
  }
  useEffect(()=>{if(pinned.current)bottom();else show(true)},[rows])
  const s=data?.scorecard.at(-1)
  return <section className="wrap page discussion">
    <div className="between"><div className="kicker"><MessagesSquare/>Demo · Match room</div>
      <span role="status" className={'signal '+(live?'on':'')}>{connection}</span></div>
    <h1 className="display">Fan <em>Chat</em></h1>
    <div className="chat-grid"><div className="thread">
      {failed&&<button className="text-link" onClick={reload}>History unavailable · Retry</button>}
      <div role="log" aria-label="Match messages" tabIndex={0} ref={log} onScroll={e=>{
        const el=e.currentTarget
        pinned.current=el.scrollHeight-el.scrollTop-el.clientHeight<42
        if(pinned.current)show(false)
      }}>
        {!rows?!failed&&<Loading text="Loading messages…"/>:!rows.length?<div className="chat-empty"><MessagesSquare size={38}/>
          <h2>Start the conversation</h2><p>What changed the game for you?</p></div>:
          rows.map(m=><article key={m.number}><span className="avatar">{initials(m.name)}</span>
            <div><b>{m.name}</b> <time dateTime={m.at}>{new Date(m.at).toLocaleString()}</time><p>{m.text}</p></div></article>)}
      </div>
      {unread&&<button className="text-link" onClick={bottom}>New messages ↓</button>}
      {user?<Composer key={user.id} live={live&&!!rows&&!failed} reload={reload}/>:
        <Link className="btn" to="/login" state={{from:'/chat'}}>Log in to chat ↗</Link>}
    </div>
    <aside><div className="kicker">Match pulse</div>
      {s&&<><h2>{s.batting} {s.runs}/{s.wickets}</h2><p>vs {s.bowling} · {s.overs} overs</p></>}
      <Link className="text-link" to="/matches/demo">Match centre ↗</Link>
      <h3>Keep it sporting</h3><p>Debate the delivery. Respect the fans. English, Hindi and Hinglish are welcome.</p>
      <p>Up to 5 attempts every 10 seconds. Sending pauses when moderation is unavailable.</p>
    </aside></div>
  </section>
}
