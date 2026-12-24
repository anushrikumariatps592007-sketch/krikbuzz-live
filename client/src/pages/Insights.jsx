import {Recap} from '../components/Recap'
import {Assistant,Line} from '../components/Assistant'
import {useMemo,useState} from 'react'
import {ChartNoAxesCombined} from 'lucide-react'
import {useLive,Loading} from '../context/Live'

export function Insights({full=false}){
  const {data,connection}=useLive()
  const card=data?.scorecard.at(-1)
  const rows=useMemo(()=>{
    const overs=[]
    for(const b of data?.history||[]){
      if(b.innings!==card.innings)continue
      const row=overs[b.over-1]??={over:b.over,runs:0,wickets:[],legal:0}
      row.runs+=b.total
      row.cumulative=b.score.runs
      row.legal+=Number(b.legal)
      if(b.dismissal)row.wickets.push(b.striker+' · '+(b.over-1)+'.'+b.delivery)
      row.rate=b.score.legal?Number((6*b.score.runs/b.score.legal).toFixed(2)):null
    }
    return overs
  },[data,card])
  const top=Math.max(1,...rows.map(r=>r.runs))
  const peak=Math.max(1,...rows.map(r=>r.rate))
  const wickets=rows.flatMap(r=>r.wickets)
  const sum=field=>card.batters.reduce((n,b)=>n+b[field],0)
  const Title=full?'h1':'h2'
  return <section className="wrap band insights">
    <div className="kicker"><ChartNoAxesCombined size={19}/>Match insights / {connection} {card&&' · '+card.batting+' · Innings '+card.innings}</div>
    <Title className="display">Match intelligence</Title>
    {full&&<Assistant/>}
    {full&&data?.scorecard.filter(c=>c.closed).map(c=><Recap key={data.cycle+'-'+c.innings} cycle={data.cycle} innings={c.innings}/>)}
    {full&&data?.cycle>1&&<Previous cycle={data.cycle-1}/>}

    {!data?<Loading/>:!rows.length?<p>Waiting for the first delivery of this innings.</p>:<>
      {full&&<>
        <h3>Runs progression · {card.batting} {card.runs}/{card.wickets}</h3>
        <p>Innings total at each over · {card.overs} overs played {card.target&&' · Target '+card.target+' · Required rate '+((card.target-card.runs)*6/(card.limit-card.legal)).toFixed(2)}</p>
        <svg className="worm" viewBox="0 0 600 125" role="img" aria-label="Runs by over. Cumulative values in the over data table.">
          <polyline fill="none" stroke="#22c55e" strokeWidth="3" points={'10,115 '+rows.map((r,i)=>
            (10+580*(i+1)/rows.length)+','+(115-100*r.cumulative/Math.max(1,card.runs))).join(' ')}/>
          <text x="12" y="20" fill="#d4af37">{card.runs} runs</text>
        </svg>
        <h3>Commentary highlights</h3>
        {data.history.filter(b=>b.innings===card.innings&&(b.dismissal||b.bat>=4)).slice(-3).map(b=>
          <div key={b.seq} className="line"><b>#{b.seq} · {b.striker} · {b.dismissal||b.bat+' runs'}</b><Line ball={b}/></div>)}
        {!card.wickets&&!sum('fours')&&!sum('sixes')&&<p>Waiting for a boundary or wicket.</p>}
      </>}
      <div className="chart-grid">
        <div>
          <h3>Runs per over</h3>
          <div className="histogram" aria-hidden="true">{rows.map(r=><div key={r.over}>
            <span>{r.runs}</span><i style={{height:Math.max(1,115*r.runs/top)}} className={r.legal<6?'partial':''}/>{r.over}</div>)}</div>
          <p>Over number · Gold marks an unfinished over</p>
        </div>
        <div><h3>Run rate · Runs per six balls</h3>
          <svg className="rate" viewBox="0 0 320 125" role="img" aria-label="Cumulative rate by over. Exact values in the over table.">
            {[0,.5,1].map(t=><g key={t}><text x="0" y={105-90*t}>{(peak*t).toFixed(1)}</text><path d={'M32 '+(102-90*t)+'H313'}/></g>)}
            {rows.map(({over,rate},i)=>{
              if(rate==null)return null
              const x=32+280*i/Math.max(1,rows.length-1)
              const y=102-90*rate/peak
              const previous=rows[i-1]?.rate
              return <g key={over}>
                {previous!=null&&<line x1={x-280/(rows.length-1)} y1={102-90*previous/peak} x2={x} y2={y}/>}
                <circle cx={x} cy={y} r="3"/><text textAnchor="middle" x={x} y="121">{over}</text>
              </g>
            })}
          </svg>
          <p>Over number · Current rate {card.runRate??'pending'}</p></div>
      </div>
      <div className="metrics"><div><b>{sum('fours')}</b>Fours</div><div><b>{sum('sixes')}</b>Sixes</div>
        <div><b>{card.wickets}</b>Wickets</div><div><b>{card.overs}</b>Of {data.oversLimit} overs</div></div>
      <progress aria-label="Innings progress" value={card.legal} max={card.limit}/>
      <div className="chart-grid performance">
        <div><h3>Batting performance</h3><p>Runs · Balls faced · Strike rate</p>
          {card.batters.map(b=><div key={b.name} className="between line"><b>{b.name}{b.striker?' *':''}</b>
            <span>{b.runs} · {b.faced} · {b.strikeRate??'—'}</span></div>)}</div>
        <div><h3>Bowling performance</h3><p>Wickets / Runs · Overs · Economy</p>
          {card.bowlers.map(b=><div key={b.name} className="between line"><b>{b.name}</b>
            <span>{b.wickets}/{b.conceded} · {b.overs} · {b.economy??'—'}</span></div>)}</div>
      </div>
      <h3>Wicket timeline</h3><p>{wickets.join('   /   ')||'No wickets this innings.'}</p>
      <details><summary>Over data and run rates</summary>
        <table className="ranking"><thead><tr><th>Over</th><th>Runs / total</th><th>Legal balls</th><th>Rate</th><th>Wickets</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.over}><td>{r.over}</td><td>{r.runs} / {r.cumulative}</td><td>{r.legal}</td><td>{r.rate??'—'}</td><td>{r.wickets.length}</td></tr>)}</tbody>
        </table>
      </details>
    </>}
  </section>
}

function Previous({cycle}){
  const [open,set]=useState(false)
  return <details onToggle={e=>set(e.currentTarget.open)}>
    <summary>Previous match highlights</summary>
    {open&&[1,2].map(n=><Recap key={cycle+'-'+n} cycle={cycle} innings={n}/>)}
  </details>
}
