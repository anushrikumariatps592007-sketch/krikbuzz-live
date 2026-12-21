import {createContext,useContext,useState,useEffect,useCallback} from 'react'
import {Outlet} from 'react-router-dom'
import {useMatch} from '../hooks/useMatch'
import {useAuth} from './Auth'
import {api} from '../services/api'

const Live=createContext(null)
export const useLive=()=>useContext(Live)
const path='matches/demo/'
export function LiveLayout(){
  const {token,logout}=useAuth()
  const [board,setBoard]=useState()
  const [personal,setPersonal]=useState()
  const [failure,setFailure]=useState('')
  const [refresh,retry]=useState(0)
  const [revision,reloadHistory]=useState(0)
  const reload=useCallback(()=>retry(n=>n+1),[])
  const accept=useCallback(next=>{
    setFailure('')
    setBoard(old=>!old || next.cycle>old.cycle ||
      (old.cycle===next.cycle && next.version>=old.version)?next:old)
  },[])
  const resource=useMatch(accept,reload)
  const cycle=resource.data?.cycle
  const live=resource.connection==='Live' && !resource.data?.stalled
  const current=board?.cycle===cycle?board:null
  const historyChanged=useCallback(()=>reloadHistory(n=>n+1),[])

  useEffect(()=>{
    if(!cycle) return
    let active=true
    setFailure('')
    api(path+'leaderboard').then(data=>{if(active)accept(data)})
      .catch(()=>{if(active)setFailure('Standings unavailable.')})
    return ()=>{active=false}
  },[cycle,refresh,accept])

  useEffect(()=>{
    if(!token || !cycle){setPersonal(null);return}
    let active=true
    api(path+'predictions',{token}).then(data=>{if(active)setPersonal({token,...data})})
      .catch(e=>{
        if(!active)return
        if(e.status===401) logout()
        else setPersonal({token,error:'Could not load predictions.'})
      })
    return ()=>{active=false}
  },[cycle,current?.version,refresh,revision,token,logout])

  return <Live.Provider value={{...resource,live,board:current,personal:token && personal?.token===token?personal:null,
    failure,retry:reload,historyChanged}}><Outlet/></Live.Provider>
}

export function Loading({text='Loading match…'}){
  return <p className="skeleton" role="status">{text}</p>
}
