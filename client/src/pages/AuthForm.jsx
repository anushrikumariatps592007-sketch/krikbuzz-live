import {useState} from 'react'
import {Link,useNavigate,useLocation} from 'react-router-dom'
import {ArrowRight,Eye,EyeOff} from 'lucide-react'
import {useAuth} from '../context/Auth'

export function AuthForm({signup=false}){
  const [show,setShow]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const {authenticate}=useAuth()
  const navigate=useNavigate()
  const {state}=useLocation()
  const title=signup?'Create account':'Log in'
  async function submit(event) {
    event.preventDefault()
    const data=Object.fromEntries(new FormData(event.currentTarget))
    if (signup && !data.name.trim()) return setError('Enter your name.')
    if (!data.password.trim() || new TextEncoder().encode(data.password).length>72) return setError('Enter a password up to 72 bytes.')
    setBusy(true)
    setError('')
    try {
      await authenticate(signup?'signup':'login',data)
      navigate(['/profile','/admin','/predictions','/chat','/insights'].includes(state?.from)?state.from:'/matches/demo',{replace:true})
    } catch(e) {
      setError(e.status?e.message:'Unable to connect. Please try again.')
    } finally {setBusy(false)}
  }
  return <div className="auth-bg"><div className="wrap">
    <form className="panel auth" onSubmit={submit}>
      <div className="eyebrow">{signup?'Fan registration':'Fan access'}</div>
      <h1>{signup?'Join Krikbuzz':'Welcome back'}</h1>
      {signup&&<label>Name<input name="name" required maxLength={60} autoComplete="name" placeholder="Your name"/></label>}
      <label>Email<input name="email" required type="email" maxLength={254} autoComplete="email" placeholder="you@example.com"/></label>
      <label htmlFor="password">Password</label>
      <div className="relative">
        <input name="password" id="password" required type={show?'text':'password'} minLength={6} autoComplete={signup?'new-password':'current-password'} placeholder={signup?'At least 6 characters':'Your password'}/>
        <button className="eye" type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button>
      </div>
      {error&&<p className="error" role="alert">{error}</p>}
      <button disabled={busy} className="btn w-full mt-6">{busy?'Please wait…':title}<ArrowRight size={18}/></button>
      <p className="mt-6 text-center">{signup?'Already a member? ':'New here? '}<Link state={state} to={signup?'/login':'/signup'}>{signup?'Log in':'Sign up'}</Link></p>
    </form>
  </div></div>
}
