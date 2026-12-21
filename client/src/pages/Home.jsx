import {Link} from 'react-router-dom'
import {ArrowRight,ArrowUpRight,Radio,Target,ChevronDown,AudioLines} from 'lucide-react'
import {useAuth} from '../context/Auth'
import {useLive,Loading} from '../context/Live'
import {Brand,links} from '../layouts/Header'
import {Outcome,description} from '../components/MatchBoard'
import {Arena,Champions} from './Arena'
import {Insights} from './Insights'

const match='/matches/demo'
function Opening(){
  const {data,connection,live}=useLive()
  const s=data?.scorecard.at(-1)
  const ball=data?.lastBalls.at(-1)
  return <>
    <div className="ticker"><div className="wrap">
      <span className={'signal '+(live?'on':'')} role="status">{live?'Live':connection==='Live'?'Syncing':connection}</span>
      {s?<><b>{s.batting} {s.runs}/{s.wickets}</b><span>{s.overs} ov</span><span>vs {s.bowling}</span>
        <span className="last">Last ball · {ball?description(ball):'Awaiting play'}</span>
        <Link to={match}>Match centre <ArrowUpRight size={15}/></Link></>:<span>Waiting for match data</span>}
    </div></div>
    <section className="opening">
      <img className="player" src="/hero.webp" fetchPriority="high" alt=""/>
      <div className="wrap">
        <div className="kicker"><span className="dash"/> Real-time cricket · Simulator</div>
        <h1 className="display">The game<br/><em>never stops<span>.</span></em></h1>
        <p>Experience every delivery, predict the next over and compete with cricket fans in real time.</p>
        <div className="actions"><Link className="btn" to={match}>Enter Match Centre <ArrowRight size={19}/></Link>
          <Link className="btn outline" to="/predictions"><Target size={18}/>Start Predicting</Link></div>
        <a href="#featured" className="explore"><ChevronDown size={18}/> Explore</a>
        {s&&<Link className="hud" to={match}><span><Radio size={15}/>{live?'Live score':'Last score'} · {s.batting}</span>
          <strong>{s.runs}/{s.wickets}</strong> {s.overs} ov <ArrowUpRight size={18}/></Link>}
      </div>
    </section>
  </>
}
function Featured(){
  const {data,connection}=useLive()
  const s=data?.scorecard.at(-1)
  const team=id=>data.teams.find(t=>t.id===id).name
  return <section id="featured" className="wrap band">
    <div className="kicker"><Radio size={16}/>Featured match / {connection} {s&&' · T'+data.oversLimit+' · Match '+data.cycle}</div>
    {!s?<Loading/>:<div className="broadcast">
      <div><h2>{team(s.batting)} <small>vs</small> {team(s.bowling)}</h2>
        <p>{s.batting} batting · {s.target?'Need '+(s.target-s.runs)+' from '+(s.limit-s.legal)+' balls':'Setting the target'}</p>
        <strong>{s.runs}<em>/</em>{s.wickets}</strong> <b>{s.overs} ov · RR {s.runRate??'—'}</b>
        <progress aria-label="Balls played" value={s.legal} max={s.limit}/>
      </div>
      <div><p>Recent deliveries · Innings {s.innings}</p>
        <div className="delivery-row">{!s.legal&&!s.extras?'Waiting for the first delivery':data.lastBalls.filter(b=>b.innings===s.innings).map(b=><Outcome key={b.seq} ball={b}/>)}</div>
        <Link className="text-link" to={match}>Open Full Scorecard <ArrowUpRight size={19}/></Link>
      </div>
    </div>}
  </section>
}

function Footer(){
  return <footer><div className="wrap">
    <div className="footgrid"><div><Brand/><p>Live simulated cricket, ball-by-ball analysis and fan predictions. All matches and teams are fictional.</p></div>
      <div><h3>Platform</h3>{links.slice(1,4).map(([url,title])=><Link key={url} to={url}>{title}</Link>)}</div>
      <div><h3>Explore</h3><Link to="/insights">Match Insights</Link><a href="#how">How It Works</a><a href="#faq">Help & FAQ</a></div>
      <div id="faq"><h3>Help & FAQ</h3>
        <details><summary>When do picks lock?</summary><p>On the first attempt of the over, including a wide or no-ball.</p></details>
        <details><summary>Why did my rank reset?</summary><p>Each new match starts a fresh leaderboard. Your profile keeps your points.</p></details>
        <details><summary>What if play ends early?</summary><p>Started overs use actual runs. Unplayed picks are void.</p></details>
      </div>
    </div>
    <div className="between credit"><span>© {new Date().getFullYear()} Krikbuzz Live</span><span>Anushri Kumari · AccioJob India AI Open · Round 2</span></div>
  </div></footer>
}

export function Home(){
  const {user}=useAuth()
  return <>
    <Opening/><Featured/>
    <section className="story split">
      <img src="/ball.webp" loading="lazy" alt="Red cricket ball on dew-covered grass"/>
      <div><div className="kicker">Inside the feed</div><h2 className="display">Beyond the<br/>scoreboard</h2>
        <p>Watch the strike change, follow a chase or see exactly where an over turned. Every delivery travels from the scorer to your screen over a live WebSocket.</p>
        <p>Lose your connection? Missed balls replay in order before live play resumes.</p>
        <Link className="text-link" to="/insights">Break down the innings ↗</Link></div>
    </section>
    <Arena/><Insights/><Champions/>
    <section className="future band"><div className="wrap split">
      <div><div className="kicker"><AudioLines/>Upcoming · AI features</div>
        <h2 className="display">The future<br/>of cricket</h2></div>
      <div>{['AI ball-by-ball commentary','Ask the Match','AI-moderated fan chat'].map((label,i)=>
        <h3 className="line" key={label}><em>0{i+1}</em> {label}</h3>)}</div>
    </div></section>
    <section className="wrap band" id="how"><h2 className="display">How it works</h2>
      <ol className="journey">{['Join the platform','Follow live play','Predict the next over','Earn points and compete'].map((t,i)=>
        <li key={t}><span>0{i+1}</span>{t}</li>)}</ol></section>
    <section className="finale band">
      <img loading="lazy" alt="" src="/stadium.webp"/>
      <div className="wrap"><h2 className="display">Every ball is a<br/>new possibility.</h2>
        <div className="actions"><Link className="btn" to={match}>Join the Match <ArrowRight size={18}/></Link>
          <Link className="btn outline" to={user?'/predictions':'/signup'}>{user?'Start Predicting':'Create Account'}</Link></div>
      </div>
    </section>
    <Footer/>
  </>
}
