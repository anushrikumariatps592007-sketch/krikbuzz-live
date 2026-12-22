import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {Sparkles} from 'lucide-react'
import {useLive} from '../context/Live'
import {useAuth} from '../context/Auth'
import {api} from '../services/api'
import '../styles/assistant.css'

const suggestions=['What is the current score?','Who is batting now?','What happened in the previous over?']
export function Assistant(){
  const {data}=useLive()
  useEffect(()=>{
    if(data?.cycle&&location.hash==='#ask')document.getElementById('ask')?.scrollIntoView()
  },[data?.cycle])
  return data?<Questions key={data.cycle} match={data}/>:null
}
function Questions({match}){
  const {token,logout}=useAuth()
  const [draft,edit]=useState('')
  const [turns,set]=useState([])
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const active=useRef()
  const log=useRef()
  const card=match.scorecard.at(-1)
  useEffect(()=>()=>active.current?.abort(),[])
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[turns])
  async function ask(question){
    if(busy||!question.trim())return
    edit(question)
    wait(true)
    warn('')
    const controller=active.current=new AbortController()
    try{
      const {answer}=await api('matches/demo/ask',{token,cycle:match.cycle,body:{question},
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])})
      if(!controller.signal.aborted){
        set(old=>[...old.slice(-9),{question,answer}])
        edit('')
      }
    }catch(e){
      if(controller.signal.aborted)return
      if(e.status===401)await logout()
      warn(e.status?e.message:'Could not connect. Please retry.')
    }finally{if(!controller.signal.aborted)wait(false)}
  }
  function clear(){
    active.current?.abort()
    wait(false);set([]);edit('');warn('')
  }
  return <section className="assistant panel" id="ask">
    <div className="between"><div className="kicker"><Sparkles size={18}/>AI · Match {match.cycle}</div>
      <button onClick={clear}>Clear conversation</button></div>
    <h2>Ask the Match</h2>
    <p>Innings {card.innings} · {card.batting} {card.runs}/{card.wickets} · {card.overs} overs · RR {card.runRate??'—'}</p>
    {!token?<Link className="text-link" to="/login" state={{from:'/insights'}}>Log in to ask ↗</Link>:<>
      <div className="answers" ref={log} role="log" aria-label="Match questions">
        {!turns.length&&<p>Ask about the current innings in English, Hindi or Hinglish. Answers show the delivery used.</p>}
        {turns.map(({question,answer},i)=><div key={i}><b>{question}</b><p>{answer}</p></div>)}
      </div>
      <div className="suggestions">{suggestions.map(q=><button key={q} disabled={busy} onClick={()=>ask(q)}>{q}</button>)}</div>
      <form onSubmit={e=>{e.preventDefault();ask(draft.trim())}}>
        <input aria-label="Match question" placeholder="Ask about this innings…" value={draft} maxLength={400} readOnly={busy} onChange={e=>{edit(e.target.value);warn('')}}/>
        <button className="btn" disabled={busy||!draft.trim()}>{busy?'Checking…':error?'Retry':'Ask'}</button>
      </form>
      {error&&<p role="alert" className="error">{error}</p>}
    </>}
  </section>
}

export function Line({ball}){
  const {lines}=useLive()
  const line=lines[ball.seq]
  const status=line?.state==='ready'?'AI commentary':line?.state==='unavailable'?'AI unavailable':
    line?.state==='delayed'||Date.now()-Date.parse(ball.at)>30000?'AI delayed':'AI pending'
  return <p className="ai-line"><span>{status}</span> {line?.text||('· Non-AI '+(line?.fallback||'score feed'))}</p>
}
