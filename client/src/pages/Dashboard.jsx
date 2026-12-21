import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Radio,Activity,RefreshCw,Clock3,ShieldCheck} from 'lucide-react'
import {useResource} from '../hooks/useResource'
import {useAuth} from '../context/Auth'

function Status({resource}) {
  const {data,error,reload}=resource
  return <div className="status" role="status">
    <Activity size={16}/>{error|| (data?'API connected':'Checking API…')}
    <button aria-label="Refresh connection" onClick={reload}><RefreshCw size={16}/></button>
  </div>
}
export function Dashboard(){
  const health=useResource('health')
  const {user}=useAuth()
  const [tab,select]=useState('Scorecard')
  return <div className="wrap page">
    <div className="section-head flex-wrap gap-3"><h1>Match centre</h1><Status resource={health}/></div>
    <section className="panel pitch">
      <div className="eyebrow"><Radio size={18}/>Simulated · demo</div>
      <h2>Waiting for the first ball</h2>
      <p>The simulator hasn’t started yet. Scores will appear here when play begins.</p>
      <div className="stats">{['Runs / Wickets','Overs','Run rate'].map(label=><div key={label}>{label}<strong>—</strong></div>)}</div>
    </section>
    <div className="grid lg:grid-cols-3 gap-5 mt-5">
      <section className="panel lg:col-span-2">
        <div className="tabs">{['Scorecard','Commentary'].map(name=><button key={name} aria-pressed={tab===name} onClick={()=>select(name)}>{name}</button>)}</div>
        {tab==='Scorecard'?['Batting','Bowling'].map(name=><div className="line" key={name}><h3>{name}</h3><p>No {name.toLowerCase()} figures yet.</p></div>):
        <div className="line"><h3>Ball by ball</h3><p>No deliveries recorded.</p></div>}
      </section>
      <aside className="panel">
        <Clock3 className="accent"/><h3 className="mt-4">Recent deliveries</h3>
        <div className="balls" aria-label="No deliveries">{Array.from({length:6},(_,i)=><span key={i}>–</span>)}</div>
        <p>Last six attempts, including extras.</p>
        <Link className="btn outline mt-6" to={user?'/profile':'/login'}>{user?'View profile':'Log in as a fan'}</Link>
      </aside>
    </div>
  </div>
}
export function Account({admin=false}){
  const {user,logout}=useAuth()
  const resource=useResource(admin?'admin/status':'auth/me',true)
  return <div className="wrap page"><section className="panel auth mx-auto">
    <div className="eyebrow"><ShieldCheck size={18}/>{user.role} account</div>
    <h1>{admin?'Admin status':'My profile'}</h1>
    <Status resource={resource}/>
    {resource.data && (admin?<p className="mt-5">Admin access verified by the server.</p>:<div className="line"><h3>{resource.data.user.name}</h3><p>{resource.data.user.email}</p></div>)}
    <button className="btn outline mt-6" onClick={logout}>Log out</button>
  </section></div>
}
