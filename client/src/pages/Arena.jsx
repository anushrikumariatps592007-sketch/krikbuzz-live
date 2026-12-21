import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Trophy,ArrowUpRight,LockKeyhole,Check,Target} from 'lucide-react'
import {useAuth} from '../context/Auth'
import {useLive,Loading} from '../context/Live'
import {api} from '../services/api'

const key=p=>p && [p.cycle,p.innings,p.over].join('-')
export const initials=name=>name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase()

function Picker({open,saved}){
  const {user,token,logout}=useAuth()
  const {live,historyChanged,personal}=useLive()
  const [choice,select]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [receipt,setReceipt]=useState('')
  const picked=saved?.bucket||receipt
  const disabled=!live || !open || !!picked || busy || user?.role==='admin'
  async function submit(){
    if(disabled || !choice) return
    setBusy(true)
    setError('')
    try{
      const {cycle,innings,over}=open
      await api('matches/demo/predictions',{token,cycle,body:{innings,over,bucket:choice}})
      setReceipt(choice)
    } catch(e){
      if(e.status===401) logout()
      setError(e.status?e.message:'Connection interrupted. Check history before trying again.')
    } finally{
      historyChanged()
      setBusy(false)
    }
  }
  return <div className="pick-box">
    <div className="between"><h3>{open?'Innings '+open.innings+' · Over '+open.over:'Final over'}</h3>
      <span className="badge">{!live?'Paused':picked?'Submitted':!open?'Locked':'Open'}</span></div>
    <div className="buckets" role="group" aria-label="Upcoming over runs">
      {['0-5','6-10','11+'].map(range=><button key={range} disabled={disabled}
        aria-pressed={(picked||choice)===range} onClick={()=>select(range)}>{range}<small>runs</small></button>)}
    </div>
    {!live?<p>Waiting for a live connection.</p>:!open?<p>Predictions reopen when the next innings starts.</p>:
      user?.role==='admin'?<p>Only fan accounts can predict.</p>:picked?
      <strong className="feedback" role="status"><Check/>Prediction saved · {picked} runs · Pending</strong>:
      user?<button className="btn w-full" disabled={busy||!choice||!personal?.history} onClick={submit}>
        <LockKeyhole size={17}/>{busy?'Saving…':'Submit prediction'}</button>:
      <Link className="btn w-full" state={{from:'/predictions'}} to="/login">Log in to predict <ArrowUpRight size={18}/></Link>}
    {error&&<p className="error" role="alert">{error}</p>}
  </div>
}

export function Arena({full=false}){
  const {data,personal,connection,retry}=useLive()
  const {user}=useAuth()
  const open=data?.open
  const Title=full?'h1':'h2'
  return <>
    <section className="arena band"><div className="wrap split">
      <div><div className="kicker"><Target size={17}/>Prediction arena {data&&' / Match '+data.cycle}</div>
        <Title className="display">Think ahead.<br/><em>Play smart.</em></Title>
        <p>Call the next over before its first delivery. Wides and no-balls count. Once submitted, your pick is final.</p>
        <div className="rules"><span><b>+10</b>Exact</span><span><b>+3</b>Adjacent</span><span><b>0</b>Opposite</span></div>
        {!full&&<Link className="text-link" to="/predictions">{user?'My predictions':'Explore predictions'} ↗</Link>}
      </div>
      <div>{data?<Picker key={key(open)||'locked'} open={open} saved={personal?.history?.find(p=>key(p)===key(open))}/>:
        <Loading text={connection+' · Waiting for match'}/>}
        {personal?.error&&<button className="text-link" onClick={retry}>Retry history</button>}
      </div>
    </div></section>
    {full&&<section className="wrap page">{user?<History/>:<><h2>Track your calls</h2>
      <p>Join to see your picks, points and accuracy across matches.</p>
      <Link to="/signup" state={{from:'/predictions'}} className="text-link">Create account ↗</Link></>}
    </section>}
  </>
}

function History(){
  const {data,personal,retry}=useLive()
  if(personal?.error)return <button onClick={retry}>{personal.error} Retry</button>
  if(!personal)return <Loading text="Loading history…"/>
  const {stats,history}=personal
  return <>
    <div className="metrics">{[[stats.points,'Total points'],[stats.settledCount?stats.accuracy+'%':'—','Accuracy'],
      [stats.correct,'Correct'],[stats.settledCount-stats.correct,'Incorrect']].map(([value,label])=>
        <div key={label}><b>{value}</b>{label}</div>)}</div>
    <h2>Prediction history</h2>
    <p>Recent activity · Last 100 picks across all matches</p>
    {!history.length&&<p className="line">No predictions yet. Make your first call before the next over.</p>}
    <ol>{history.map(p=><li className="activity" key={p._id}>
      <div><b>Match {p.cycle} · Innings {p.innings} · Over {p.over}</b>
        <p>Your pick {p.bucket} runs {p.actual!=null&&' · Actual '+p.actual}</p></div>
      <strong>{p.state==='settled'?'+'+p.points+' pts':p.state==='void'?'Void · No play':
        key(p)===key(data?.open)?'Pending':'Locked · Pending'}</strong>
    </li>)}</ol>
  </>
}

export function Profile(){
  const {user,logout}=useAuth()
  const {board,data,failure,retry}=useLive()
  const rank=board?.leaderboard.find(f=>f.userId===user.id)?.rank
  return <div className="wrap page">
    <div className="between profile"><div><div className="kicker">{user.role} account · My profile</div>
      <h1>{user.name}</h1><p>{user.email}</p></div><span className="avatar">{initials(user.name)}</span></div>
    <div className="between line">{failure?<button onClick={retry}>Retry standings</button>:
      <b>Match {data?.cycle} · {rank?'Rank #'+rank:board?'Unranked':'Loading rank…'}</b>}
      <button className="btn small outline" onClick={logout}>Log out</button></div>
    <History/>
    <Link to="/predictions" className="text-link">Go to predictions ↗</Link>
  </div>
}

export function Champions({full=false}){
  const {board,data,failure,retry,connection}=useLive()
  const {user}=useAuth()
  const entries=board?.leaderboard
  const me=entries?.find(f=>f.userId===user?.id)
  const Title=full?'h1':'h2'
  return <section className="band champions"><div className="wrap">
    <div className="kicker"><Trophy size={16}/>Leaderboard · {connection} {data&&' / Match '+data.cycle}</div>
    <Title className="display">Champions arena</Title>
    {failure?<button className="text-link" onClick={retry}>{failure} Retry</button>:!entries?<Loading text="Loading standings…"/>:
      !entries.length?<div className="empty"><Trophy size={50}/><h3>The podium is open</h3>
        <p>Rankings appear after the first predictions settle this match.</p>
        <Link to="/predictions" className="text-link">Make a prediction ↗</Link></div>:<>
      <ol className="podium">{entries.slice(0,3).map(f=><li key={f.userId}>
        <span>#{f.rank}</span><b>{f.name}</b><strong>{f.points} pts</strong></li>)}</ol>
      {user&&<p className="my-rank">Your position · {me?'#'+me.rank+' / '+entries.length+' · '+me.points+' pts':'Unranked this match'}</p>}
      <table aria-label="Leaderboard" className="ranking"><thead><tr><th>Rank</th><th>Fan</th><th>Correct / Settled</th><th>Accuracy</th><th>Pts</th></tr></thead>
        <tbody>{entries.slice(0,full?entries.length:5).map(f=><tr key={f.userId} className={f===me?'accent':''}>
          <td>#{f.rank}</td><th scope="row">{f.name}</th><td>{f.correct} / {f.settledCount}</td><td>{f.accuracy}%</td><td>{f.points}</td>
        </tr>)}</tbody></table>
      <p>Highest points first. Ties use ascending fan ID.</p>
    </>}
    {!full&&<Link to="/leaderboard" className="text-link">View full leaderboard ↗</Link>}
  </div></section>
}
