import {Link,NavLink} from 'react-router-dom'
import {Menu,X,UserRound} from 'lucide-react'
import {useState} from 'react'
import {useAuth} from '../context/Auth'

export function Header() {
  const {user}=useAuth()
  const [open,toggle]=useState(false)
  return <header onKeyDown={e=>{if(e.key==='Escape')toggle(false)}}>
    <div className="wrap bar" onClick={e=>{if(e.target.closest('a'))toggle(false)}}>
      <Link className="brand" to="/" aria-label="Krikbuzz Live home">
        <svg width="40" height="40" viewBox="0 0 44 44" aria-hidden="true">
          <path fill="currentColor" d="M0 18h15L6 30H0l8-8H0zM7 11h14l-4 4H4z"/>
          <circle cx="26" cy="22" r="17" fill="currentColor"/>
          <path d="M13 11Q31 14 38 34" fill="none" stroke="#081510" strokeWidth="6"/>
          <path d="M13 11Q31 14 38 34" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2"/>
        </svg>Krikbuzz<span>Live</span>
      </Link>
      <nav id="nav" className={open?'expanded':''}>
        <NavLink to="/">Home</NavLink><NavLink to="/matches/demo">Match centre</NavLink>
        {user?.role==='admin'&&<NavLink to="/admin">Admin</NavLink>}
      </nav>
      <div className="flex items-center gap-5 ml-auto">
        {user?<Link className="btn outline small" to="/profile"><UserRound size={17}/>Profile</Link>:
        <><Link className="login-link" to="/login">Log in</Link><Link className="btn small" to="/signup">Sign up</Link></>}
      </div>
      <button aria-controls="nav" aria-label="Menu" aria-expanded={open} className="menu" onClick={()=>toggle(!open)}>{open?<X/>:<Menu/>}</button>
    </div>
  </header>
}
