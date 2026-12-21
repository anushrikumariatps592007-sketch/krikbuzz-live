import {Activity,RefreshCw,ShieldCheck} from 'lucide-react'
import {useResource} from '../hooks/useResource'
import {useAuth} from '../context/Auth'
import {useMatch} from '../hooks/useMatch'
import {MatchBoard} from '../components/MatchBoard'
import '../styles/match.css'

function Status({resource}) {
  const {data,error,reload}=resource
  return <div className="status" role="status">
    <Activity size={16}/>{error|| (data?'API connected':'Checking API…')}
    <button aria-label="Refresh connection" onClick={reload}><RefreshCw size={16}/></button>
  </div>
}
export function Dashboard(){
  const resource=useMatch()
  const {data,error}=resource
  const live=!error && data?.status==='live' && !data?.stalled
  return <div className="wrap page match-page">
    <div className="section-head flex-wrap gap-3"><h1>Match centre</h1><Status resource={resource}/></div>
    {!data?<div className="panel" role="status">{error?'Unable to load the match. Retrying…':'Loading scorecard…'}</div>:<>
      {!live&&<p className="stale">Updates paused · Last delivery {data.lastBallAt?new Date(data.lastBallAt).toLocaleTimeString():'pending'}</p>}
      <MatchBoard key={data.cycle} view={data} live={live}/>
    </>}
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
