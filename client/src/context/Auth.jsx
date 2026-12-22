import {createContext,useContext,useEffect,useCallback,useState} from 'react'
import {Navigate,useLocation} from 'react-router-dom'
import {api} from '../services/api'

const Auth=createContext(null)
export const useAuth=()=>useContext(Auth)
export function AuthProvider({children}) {
  const [session,set]=useState()
  const [expired,notice]=useState(false)
  const [failed,fail]=useState(false)
  useEffect(()=>{
    let active=true
    api('auth/restore',{body:{}}).then(data=>{
      if(active)set(data.token?data:null)
    }).catch(()=>{if(active)fail(true)})
    return ()=>{active=false}
  },[])
  useEffect(()=>{
    if (!session) return
    const expires=setTimeout(()=>{set(null);notice(true)},Math.max(0,JSON.parse(atob(session.token.split('.')[1].replaceAll('-','+').replaceAll('_','/'))).exp*1000-Date.now()))
    return ()=>clearTimeout(expires)
  },[session])
  const logout=useCallback(async()=>{
    try{await api('auth/logout',{body:{}});set(null)}
    catch{fail(true)}
  },[])
  async function authenticate(action,body) {
    const data=await api('auth/'+action,{body})
    notice(false)
    set(data)
    return data.user
  }
  if(failed)return <div className="wrap page" role="alert">Could not verify your session. Logout may be incomplete. <button className="text-link" onClick={()=>location.reload()}>Reconnect</button></div>
  if(session===undefined)return <p className="wrap skeleton">Checking session…</p>
  return <Auth.Provider value={{...session,authenticate,logout}}>{expired&&<div className="wrap line" role="status">Session expired. Please <a href="/login" className="accent">sign in again</a> to continue.</div>}{children}</Auth.Provider>
}
export function Protected({children,admin=false}) {
  const {user}=useAuth()
  const {pathname}=useLocation()
  if (!user) return <Navigate replace to="/login" state={{from:pathname}}/>
  if (admin && user.role!=='admin') return <Navigate replace to="/profile"/>
  return children
}
