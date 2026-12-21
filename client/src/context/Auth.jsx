import {createContext,useContext,useEffect,useCallback,useState} from 'react'
import {Navigate,useLocation} from 'react-router-dom'
import {api} from '../services/api'

const Auth=createContext(null)
export const useAuth=()=>useContext(Auth)
export function AuthProvider({children}) {
  const [session,set]=useState(null)
  useEffect(()=>{
    if (!session) return
    const expires=setTimeout(()=>set(null),30*60*1000)
    return ()=>clearTimeout(expires)
  },[session])
  const logout=useCallback(()=>set(null),[])
  async function authenticate(action,body) {
    const data=await api('auth/'+action,{body})
    set(data)
    return data.user
  }
  return <Auth.Provider value={{...session,authenticate,logout}}>{children}</Auth.Provider>
}
export function Protected({children,admin=false}) {
  const {user}=useAuth()
  const {pathname}=useLocation()
  if (!user) return <Navigate replace to="/login" state={{from:pathname}}/>
  if (admin && user.role!=='admin') return <Navigate replace to="/profile"/>
  return children
}
