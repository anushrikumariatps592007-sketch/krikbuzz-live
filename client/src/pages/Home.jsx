import {Link} from 'react-router-dom'
import {ArrowRight,Radio,ChartNoAxesCombined,Sparkles,MessagesSquare,Target} from 'lucide-react'
import {useAuth} from '../context/Auth'

const features=[
  [ChartNoAxesCombined,'Live scorecard','Follow each delivery, batting figures and run rates.'],
  [Sparkles,'Ask the Match','Get answers based on what happened on the pitch.'],
  [Target,'Over predictions','Pick a run range and compete for the top spot.'],
  [MessagesSquare,'Fan chat','Share reactions with fellow cricket fans.']
]
export function Home(){
  const {user}=useAuth()
  return <>
    <section className="hero">
      <div className="art" aria-hidden="true"/>
      <div className="wrap relative">
        <div className="hero-copy">
          <div className="eyebrow"><span className="dash"/> AI-powered cricket</div>
          <h1>Every ball.<br/><em>Every emotion.</em></h1>
          <p>Follow simulated matches ball by ball, ask questions and predict the next over with Krikbuzz Live.</p>
          <div className="flex flex-wrap gap-3">
            <Link className="btn" to="/matches/demo"><Radio size={20}/>Match centre<ArrowRight size={18}/></Link>
            <Link className="btn outline" to={user?'/profile':'/signup'}>{user?'My profile':'Join for free'}</Link>
          </div>
        </div>
      </div>
    </section>
    <section className="wrap features">
      <div className="section-head"><h2>Inside the match centre</h2><span>Simulated cricket</span></div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {features.map(([Icon,title,text])=><article className="feature" key={title}>
          <Icon size={26}/><h3>{title}</h3><p>{text}</p>
          {title==='Live scorecard'?<Link className="feature-link" to="/matches/demo">View scorecard →</Link>:<small className="feature-label">Coming soon</small>}
        </article>)}
      </div>
    </section>
  </>
}
