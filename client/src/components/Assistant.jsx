import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {Sparkles,Mic,MicOff,Volume2,Square} from 'lucide-react'
import {useLive} from '../context/Live'
import {useAuth} from '../context/Auth'
import {api} from '../services/api'
import '../styles/assistant.css'

const suggestions=['What is the current score?','Who is batting now?','What happened in the previous over?']
const getSpeechRecognition=()=>typeof window!=='undefined'?(window.SpeechRecognition||window.webkitSpeechRecognition):null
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
  const [listening,setListening]=useState(false)
  const [voiceLang,setVoiceLang]=useState('en-IN')
  const [speakingIdx,setSpeakingIdx]=useState(null)
  const active=useRef()
  const recRef=useRef(null)
  const log=useRef()
  const speechSupported=Boolean(getSpeechRecognition())
  const synthSupported=typeof window!=='undefined'&&'speechSynthesis' in window
  const card=match.scorecard.at(-1)
  useEffect(()=>()=>{
    active.current?.abort()
    try{recRef.current?.stop()}catch{}
    if(synthSupported)window.speechSynthesis.cancel()
  },[synthSupported])
  useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[turns])
  function stopVoice(){
    try{recRef.current?.stop()}catch{}
    recRef.current=null
    setListening(false)
  }
  function toggleVoice(){
    if(listening){stopVoice();return}
    const SR=getSpeechRecognition()
    if(!SR){warn('Voice input is not supported in this browser. Type your question below.');return}
    warn('')
    try{
      const rec=new SR()
      rec.lang=voiceLang
      rec.interimResults=false
      rec.maxAlternatives=1
      rec.onresult=ev=>{
        const text=ev.results?.[0]?.[0]?.transcript?.trim()
        if(text)edit(text.slice(0,400))
      }
      rec.onerror=ev=>{
        warn(ev.error==='not-allowed'?'Microphone permission denied. Please allow access or type below.':'Voice input interrupted. You can edit or type below.')
        setListening(false)
      }
      rec.onend=()=>setListening(false)
      recRef.current=rec
      setListening(true)
      rec.start()
    }catch{
      setListening(false)
      warn('Could not start voice input. Please type your question below.')
    }
  }
  function toggleSpeak(text,idx){
    if(!synthSupported)return
    if(speakingIdx===idx){window.speechSynthesis.cancel();setSpeakingIdx(null);return}
    window.speechSynthesis.cancel()
    const utt=new SpeechSynthesisUtterance(text)
    utt.lang=voiceLang
    utt.onend=()=>setSpeakingIdx(null)
    utt.onerror=()=>setSpeakingIdx(null)
    setSpeakingIdx(idx)
    window.speechSynthesis.speak(utt)
  }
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
    stopVoice()
    if(synthSupported){window.speechSynthesis.cancel();setSpeakingIdx(null)}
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
        {turns.map(({question,answer},i)=><div key={i}><b>{question}</b><p>{answer} {synthSupported&&<button type="button" className="text-link" style={{marginTop:0,display:'inline-flex',fontSize:'12px'}} aria-label={speakingIdx===i?'Stop reading answer':'Read answer aloud'} onClick={()=>toggleSpeak(answer,i)}>{speakingIdx===i?<><Square size={12}/> Stop</>:<><Volume2 size={14}/> Listen</>}</button>}</p></div>)}
      </div>
      <div className="suggestions">{suggestions.map(q=><button key={q} disabled={busy} onClick={()=>ask(q)}>{q}</button>)}</div>
      <div style={{display:'flex',gap:'8px',alignItems:'center',marginBottom:'8px',flexWrap:'wrap',fontSize:'12px'}}>
        <label style={{marginTop:0,display:'inline-flex',alignItems:'center',gap:'6px',fontSize:'12px'}}>
          Voice language:
          <select aria-label="Voice language" value={voiceLang} onChange={e=>setVoiceLang(e.target.value)} style={{background:'#081510',color:'#f8fafc',border:'1px solid #ffffff40',borderRadius:'6px',padding:'4px 8px'}}>
            <option value="en-IN">English (IN)</option>
            <option value="hi-IN">Hindi (IN)</option>
          </select>
        </label>
        {listening&&<span role="status" aria-live="polite" style={{color:'#facc15'}}>Listening… speak now</span>}
        {!speechSupported&&<span style={{color:'#a4b8ae'}}>Voice input unsupported in this browser (text input available)</span>}
      </div>
      <form onSubmit={e=>{e.preventDefault();stopVoice();ask(draft.trim())}}>
        <input aria-label="Match question" placeholder="Ask about this innings…" value={draft} maxLength={400} readOnly={busy} onChange={e=>{edit(e.target.value);warn('')}}/>
        {speechSupported&&<button type="button" className="btn outline" disabled={busy} aria-label={listening?'Stop voice input':'Start voice input'} aria-pressed={listening} onClick={toggleVoice}>{listening?<MicOff size={16}/>:<Mic size={16}/>}</button>}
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
