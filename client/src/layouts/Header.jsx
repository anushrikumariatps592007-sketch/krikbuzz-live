import {Link,NavLink,useLocation} from 'react-router-dom'
import {Menu,X,ChevronDown} from 'lucide-react'
import {useState,useEffect,useRef,useLayoutEffect} from 'react'
import {useAuth} from '../context/Auth'
import {initials} from '../pages/Arena'

export const links=[['/','Home'],['/matches/demo','Live Matches'],['/predictions','Predictions'],
  ['/leaderboard','Leaderboard'],['/chat','Fan Chat'],['/insights','Match Insights'],['/insights#ask','Ask AI'],['/#how','How It Works']]
export function Brand(){
  return <Link className="brand" to="/" aria-label="Krikbuzz Live home">
    <svg width="40" height="40" viewBox="0 0 44 44" aria-hidden="true">
      <path fill="currentColor" d="M0 18h15L6 30H0l8-8H0zM7 11h14l-4 4H4z"/>
      <circle cx="26" cy="22" r="17" fill="currentColor"/>
      <path d="M13 11Q31 14 38 34" fill="none" stroke="#081510" strokeWidth="6"/>
      <path d="M13 11Q31 14 38 34" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2"/>
    </svg>Krikbuzz<span>Live</span>
  </Link>
}
export function Header(){
  const {user,logout}=useAuth()
  const [open,set]=useState(false)
  const dialog=useRef()
  const account=useRef()
  const toggle=useRef()
  const {pathname,hash,key}=useLocation()
  const header=useRef()
  useLayoutEffect(()=>{
    const root=document.documentElement
    const measure=()=>root.style.setProperty('--nav-height',header.current.offsetHeight+'px')
    const observer=new ResizeObserver(measure)
    measure()
    observer.observe(header.current)
    return ()=>{observer.disconnect();root.style.removeProperty('--nav-height')}
  },[])
  useEffect(()=>{
    dialog.current.close()
    set(false)
    if(hash)document.getElementById(hash.slice(1))?.scrollIntoView()
    else window.scrollTo(0,0)
  },[key,pathname,hash,user])
  useEffect(()=>{
    const outside=e=>{if(!account.current?.contains(e.target))set(false)}
    document.addEventListener('pointerdown',outside)
    return ()=>document.removeEventListener('pointerdown',outside)
  },[])
  const nav=links.map(([to,title])=>{
    const active=to===(pathname+hash)
    return <Link key={to} className={active?'active':''} aria-current={active?'page':undefined} to={to}>{title}</Link>
  })
  const items=user?<><NavLink to="/profile">My Profile</NavLink>
    <NavLink to="/predictions">My Predictions</NavLink>
    {user.role==='admin'&&<NavLink to="/admin">Admin Dashboard</NavLink>}
    <button onClick={logout}>Logout</button></>:<>
    <Link className="login-link" to="/login">Login</Link><Link className="btn small" to="/signup">Join Now</Link></>
  return <header ref={header}>
    <div className="wrap bar"><Brand/><nav aria-label="Primary">{nav}</nav>
      {!user?<div className="guest">{items}</div>:<div className="account" ref={account}
        onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))set(false)}}
        onKeyDown={e=>{if(e.key==='Escape'){set(false);toggle.current.focus()}}}>
        <button aria-label="Account" aria-expanded={open} ref={toggle} onClick={()=>set(!open)}>
          <span className="avatar">{initials(user.name)}</span><ChevronDown size={16}/></button>
        {open&&<div className="dropdown">{items}</div>}
      </div>}
      <button className="drawer-btn" aria-label="Menu" aria-haspopup="dialog" onClick={()=>dialog.current.showModal()}><Menu/></button>
    </div>
    <dialog ref={dialog} aria-label="Navigation" onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
      <div><div className="between"><Brand/><button aria-label="Close menu" onClick={()=>dialog.current.close()}><X/></button></div>
        <nav aria-label="Mobile">{nav}</nav><div className="drawer-items">{items}</div>
      </div>
    </dialog>
  </header>
}
