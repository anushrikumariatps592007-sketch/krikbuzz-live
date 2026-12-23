import {Recap} from '../components/Recap'
import {Line} from './Assistant'
import {useLocation} from 'react-router-dom'
import {useState,useEffect} from 'react'
import {Radio,Clock3,ChevronRight,Flag,Target} from 'lucide-react'

const decimal=value=>value==null?'—':value.toFixed(2)
function label(ball){
  if(ball.dismissal) return 'W'
  if(ball.extraType==='wide') return 'Wd'
  if(ball.extraType==='noBall') return ball.bat?'Nb+'+ball.bat:'Nb'
  return String(ball.bat)
}

export function Outcome({ball}){
  const kind=ball.dismissal?'out':!ball.legal?'extra':ball.bat===4?'four':ball.bat===6?'six':'normal'
  return <span className={'outcome '+kind} title={'Delivery #'+ball.seq}>{label(ball)}</span>
}

export function description(ball) {
  if(ball.dismissal) return 'Out · '+ball.dismissal
  const runs=ball.total+(ball.total===1?' run':' runs')
  if(!ball.legal) return (ball.extraType==='wide'?'Wide':'No-ball')+' · '+runs
  return (ball.freeHit?'Free hit · ':'')+(['Dot ball','Single','Two runs','Three runs','Four',null,'Six'][ball.bat])
}

function Timeline({balls,compact=false}){
  const visible=(compact?balls.slice(-5):balls.slice()).reverse()
  return <>
    <div className="timeline-head"><h3>Ball by ball</h3><span>Latest first</span></div>
    {!visible.length&&<p>No deliveries recorded.</p>}
    <ol className="timeline">
      {visible.map(ball=><li key={ball.seq} data-seq={ball.seq}>
        <div className="stamp">{ball.over-1}.{ball.delivery}<small>#{ball.seq}</small></div>
        <Outcome ball={ball}/>
        <div><strong>{description(ball)}</strong><p>{ball.bowler} to {ball.striker}</p><Line ball={ball}/></div>
        <b>{ball.score.runs}/{ball.score.wickets}</b>
      </li>)}
    </ol>
  </>
}

function StatsTable({card,batting=false}){
  const headers=batting?['Batting','R','B','4s','6s','SR']:['Bowling','O','R','W','Econ']
  const rows=batting?card.batters:card.bowlers
  return <div className="stats-scroll">
    <table aria-label={headers[0]+' scorecard'}>
      <thead><tr>{headers.map(text=><th key={text} scope="col">{text}</th>)}</tr></thead>
      <tbody>{rows.map(p=><tr key={p.name}>
        <th scope="row">
          {p.name}{p.striker&&<span className="star" aria-label="On strike"> *</span>}
          <small>{batting?(p.out?'Out':card.closed?'Not out':p.striker?'On strike':'Non-striker'):p.current?'Current bowler':''}</small>
        </th>
        {(batting?[p.runs,p.faced,p.fours,p.sixes,decimal(p.strikeRate)]:
          [p.overs,p.conceded,p.wickets,decimal(p.economy)]).map((value,i)=><td key={i}>{value}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

function ScoreHero({view,live}){
  const s=view.scorecard.at(-1)
  const name=id=>view.teams.find(t=>t.id===id).name
  const previous=view.previous?.result
  const needed=s.target-s.runs
  return <section className="score-hero panel">
      <div className="eyebrow"><Radio size={17}/>{live?'Live':'Last score'} · Simulated <span>/</span> T{view.oversLimit} · Match {view.cycle}</div>
      <div className="match-up">
        <h2>{name(s.batting)}</h2><span>vs</span><h2>{name(s.bowling)}</h2>
      </div>
      <div className="score-row">
        <div><span className="stat-label">{s.batting} batting</span>
          <strong aria-live="polite" data-testid="score">{s.runs}<i>/</i>{s.wickets}</strong>
        </div>
        <div><span className="stat-label">Overs</span><b>{s.overs}<small> / {view.oversLimit}</small></b></div>
        <div><span className="stat-label">Run rate</span><b>{decimal(s.runRate)}</b></div>
      </div>
      <div className="innings-note"><Flag size={16}/>{s.innings===1?'1st innings':'2nd innings'} · {s.target?
        name(s.batting)+' need '+needed+' from '+(s.limit-s.legal)+' balls':
        name(s.batting)+' batting first'}{s.freeHit&&<strong>Free hit</strong>}</div>
    {previous&&<p className="prior">Match {view.previous.cycle} · {previous.winner?
      name(previous.winner)+' won by '+previous.margin+' '+previous.unit :'Match tied'}</p>}
  </section>
}

function Recent({view}){
  const s=view.scorecard.at(-1)
  const balls=view.lastBalls.filter(b=>b.innings===s.innings)
  return <section className="panel recent">
    <h3><Clock3 size={18}/>Recent deliveries</h3>
    {balls.length?<div className="delivery-row">{balls.map(b=><Outcome key={b.seq} ball={b}/>)}<ChevronRight size={15}/></div>:<p>Waiting for the first delivery</p>}
    <div className="mini-stat"><span>Extras</span><b>{s.extras} <small>({s.wides} wd, {s.noBalls} nb)</small></b></div>
    {s.target&&<div className="mini-stat"><span>Target</span><b>{s.target}</b></div>}
    <div className="mini-stat"><span>Delivery sequence</span><b>#{view.head}</b></div>
  </section>
}

export function MatchBoard({view,live}){
  const {hash,key}=useLocation()
  const [tab,select]=useState('Scorecard')
  useEffect(()=>{
    if(hash==='#commentary'){
      select('Commentary')
      document.getElementById('commentary')?.scrollIntoView()
    }else select('Scorecard')
  },[hash,key])
  const [past,showPast]=useState(false)
  const card=past?view.scorecard[0]:view.scorecard.at(-1)
  const balls=view.history.filter(ball=>ball.innings===card.innings)
  const [bat,field]=[card.batting,card.bowling]
  return <>
    <div className="board-grid">
      <ScoreHero view={view} live={live}/>
      <Recent view={view}/>
    </div>
    <div className="board-grid details-grid">
      <section id="commentary" className="panel figures">
        <div className="tabs">
          {['Scorecard','Commentary'].map(name=><button key={name} aria-pressed={tab===name} onClick={()=>select(name)}>{name}</button>)}
        </div>
        {view.innings===2&&<div className="innings-switch">
          {view.scorecard.map(c=><button key={c.innings} aria-pressed={c.innings===card.innings}
            onClick={()=>showPast(c.innings===1)}>{c.batting} {c.runs}/{c.wickets} · {c.overs} ov</button>)}
        </div>}
        {tab==='Scorecard'?<>
          {card.closed&&<Recap key={view.cycle} cycle={view.cycle} innings={card.innings}/>}
          <StatsTable card={card} batting/>
          <div className="extras-line">{bat} extras · {card.extras} ({card.wides} wides, {card.noBalls} no-balls)</div>
          <StatsTable card={card}/>
          <p className="legend">{field} bowling · SR = strike rate · Econ = runs per over</p>
        </>:<Timeline balls={balls}/>}
      </section>
      <aside className="panel feed">
        {tab==='Scorecard'?<>
          <Timeline balls={balls} compact/>
          {balls.length>5&&<button className="view-all" onClick={()=>select('Commentary')}>View all {balls.length} deliveries <ChevronRight size={16}/></button>}
        </>:<>
          <h3><Target size={18}/>Runs per over</h3>
          {Array.from({length:balls.at(-1)?.over||0},(_,i)=>{
            const attempts=balls.filter(b=>b.over===i+1)
            return <div key={i} className="mini-stat"><span>Over {i+1}{attempts.filter(b=>b.legal).length<6?' · partial':''}</span>
              <b>{attempts.reduce((total,b)=>total+b.total,0)} runs</b></div>
          })}
        </>}
      </aside>
    </div>
  </>
}
