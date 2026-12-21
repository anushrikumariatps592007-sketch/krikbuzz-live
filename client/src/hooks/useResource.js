import {useEffect,useState} from 'react'
import {api} from '../services/api'
import {useAuth} from '../context/Auth'

export function useResource(path,privateRoute=false) {
  const {token,logout}=useAuth()
  const [result,set]=useState({})
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let active=true
    set({})
    api(path,{token:privateRoute?token:null}).then(data=>{if(active)set({data})})
      .catch(e=>{
        if (!active) return
        if (e.status===401 && privateRoute) logout()
        else set({error:e.status===403?'Access denied.':'API unavailable'})
      })
    return ()=>{active=false}
  },[path,token,attempt,privateRoute])
  return {...result,reload:()=>retry(n=>n+1)}
}
