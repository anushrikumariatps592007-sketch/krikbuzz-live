import {createContext,useContext,useEffect,useCallback,useState} from 'react'
import {Navigate,useLocation} from 'react-router-dom'
import {api} from '../services/api'

const Auth=createContext(null)
export const useAuth=()=>useContext(Auth)
export function AuthProvider({children}) {
  const [session,set]=useState()
  const [expired,notice]=useState(false)
  const [serviceUnavailable,setUnavailable]=useState(false)
  const [logoutFailed,setLogoutFailed]=useState(false)
  const [retryCount,setRetryCount]=useState(0)

  const restore=useCallback(async(signal)=>{
    try{
      const data=await api('auth/restore',{body:{},signal})
      if(signal?.aborted) return true
      set(data.token?data:null)
      setUnavailable(false)
      setLogoutFailed(false)
      return true
    }catch{
      if(signal?.aborted) return false
      // Never treat an unverified user as authenticated, and never block public navigation.
      set(null)
      setUnavailable(true)
      return false
    }
  },[])

  useEffect(()=>{
    const controller=new AbortController()
    let timer,attempt=0
    const MAX_RETRIES=3
    async function run(){
      const ok=await restore(controller.signal)
      if(ok || controller.signal.aborted || attempt>=MAX_RETRIES) return
      const delay=Math.min(30000,5000*2**attempt)
      attempt++
      setRetryCount(attempt)
      timer=setTimeout(run,delay)
    }
    void run()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[restore])

  useEffect(()=>{
    if (!session) return
    const expires=setTimeout(()=>{set(null);notice(true)},Math.max(0,JSON.parse(atob(session.token.split('.')[1].replaceAll('-','+').replaceAll('_','/'))).exp*1000-Date.now()))
    return ()=>clearTimeout(expires)
  },[session])

  const logout=useCallback(async()=>{
    try{
      await api('auth/logout',{body:{}})
      set(null)
      setLogoutFailed(false)
    }catch{
      // Clear local session state immediately so the user is never left appearing signed in.
      set(null)
      setLogoutFailed(true)
    }
  },[])

  async function authenticate(action,body) {
    if(action==='signup'){
      // Preserve API contract while keeping website signup strictly manual-login (no auto-session).
      await api('auth/signup',{body,extraHeaders:{'X-Krikbuzz-Flow':'manual-signup'}})
      set(null)
      return null
    }
    const data=await api('auth/'+action,{body})
    notice(false)
    setUnavailable(false)
    setLogoutFailed(false)
    set(data)
    return data.user
  }

  const handleManualRetry=()=>{
    setUnavailable(false)
    setLogoutFailed(false)
    void restore()
  }

  if(session===undefined)return <p className="wrap skeleton">Checking session…</p>
  return <Auth.Provider value={{...session,authenticate,logout,serviceUnavailable}}>
    {(serviceUnavailable||logoutFailed)&&<div className="wrap" role="status" aria-live="polite" style={{padding:'12px 16px',marginTop:'8px',background:'#1f2937',border:'1px solid #d4af3766',borderRadius:'8px',display:'flex',alignItems:'center',justifyContent:'space-between',gap:'12px',flexWrap:'wrap',fontSize:'14px'}}>
      <span>{logoutFailed?'Could not confirm logout with the server. Local session was cleared.':'Live session service is temporarily unavailable. Public pages remain accessible in guest mode.'}{retryCount>0&&serviceUnavailable?` (Retried ${retryCount}/3)`:''}</span>
      <button type="button" className="text-link" style={{marginTop:0}} onClick={handleManualRetry}>Retry</button>
    </div>}
    {expired&&<div className="wrap line" role="status">Session expired. Please <a href="/login" className="accent">sign in again</a> to continue.</div>}
    {children}
  </Auth.Provider>
}
export function Protected({children,admin=false}) {
  const {user}=useAuth()
  const {pathname}=useLocation()
  if (!user) return <Navigate replace to="/login" state={{from:pathname}}/>
  if (admin && user.role!=='admin') return <Navigate replace to="/profile"/>
  return children
}
