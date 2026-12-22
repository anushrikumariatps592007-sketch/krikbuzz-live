import {Link,useLocation} from 'react-router-dom'
import {Brand,links,Header} from './Header'

export function Layout({children}){
  return <><Header/><main id="main">{children}</main><Footer/></>
}

function Footer(){
  const compact=useLocation().pathname!=='/'
  return <footer className={compact?'compact':''}><div className="wrap">
    <div className="footgrid"><div><Brand/><p>Live simulated cricket, ball-by-ball analysis and fan predictions. All matches and teams are fictional.</p></div>
      <div><h3>Platform</h3>{links.slice(1,5).map(([url,title])=><Link key={url} to={url}>{title}</Link>)}</div>
      <div><h3>Explore</h3><Link to="/insights">Match Insights</Link><Link to="/insights#ask">Ask the Match</Link><Link to="/matches/demo#commentary">AI commentary</Link><a href="/#how">How It Works</a><a href="/#faq">Help & FAQ</a></div>
      <div id="faq"><h3>Help & FAQ</h3>
        <details><summary>When do picks lock?</summary><p>On the first attempt of the over, including a wide or no-ball.</p></details>
        <details><summary>Why did my rank reset?</summary><p>Each new match starts a fresh leaderboard. Your profile keeps your points.</p></details>
        <details><summary>What if play ends early?</summary><p>Started overs use actual runs. Unplayed picks are void.</p></details>
      </div>
    </div>
    <div className="between credit"><span>© {new Date().getFullYear()} Krikbuzz Live</span><span>Anushri Kumari · AccioJob India AI Open · Round 2</span></div>
  </div></footer>
}
