import {useEffect,useState} from 'react'
import {Link,useNavigate,useLocation,useSearchParams} from 'react-router-dom'
import {ArrowRight,Eye,EyeOff} from 'lucide-react'
import {useAuth} from '../context/Auth'

export function AuthForm({signup=false}){
  const [name,setName]=useState('')
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [confirmPassword,setConfirmPassword]=useState('')
  const [show,setShow]=useState(false)
  const [showConfirm,setShowConfirm]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const {authenticate}=useAuth()
  const navigate=useNavigate()
  const {state,key:locationKey}=useLocation()
  const [params]=useSearchParams()
  const registered=!signup && params.get('registered')==='1'
  const resetDone=!signup && params.get('reset')==='1'
  const title=signup?'Create account':'Log in'

  // Always start with blank controlled inputs (zero app-controlled credential transfer).
  useEffect(()=>{
    setName('')
    setEmail('')
    setPassword('')
    setConfirmPassword('')
    setError('')
    setShow(false)
    setShowConfirm(false)
  },[signup,locationKey])

  async function submit(event) {
    event.preventDefault()
    const cleanEmail=email.trim()
    if (signup && !name.trim()) return setError('Enter your full name.')
    if (!cleanEmail) return setError('Enter your email address.')
    if (!password || password.length<6 || new TextEncoder().encode(password).length>72) {
      return setError('Password must be 6 characters minimum and up to 72 bytes.')
    }
    if (signup && password!==confirmPassword) {
      return setError('Passwords do not match.')
    }
    setBusy(true)
    setError('')
    try {
      if (signup) {
        await authenticate('signup',{name:name.trim(),email:cleanEmail,password})
        // Clear signup form state and redirect to a clean, blank login form (no credentials in state or URL).
        setName('')
        setEmail('')
        setPassword('')
        setConfirmPassword('')
        navigate('/login?registered=1',{replace:true})
        return
      }
      await authenticate('login',{email:cleanEmail,password})
      setPassword('')
      navigate(['/profile','/admin','/predictions','/chat','/insights'].includes(state?.from)?state.from:'/matches/demo',{replace:true})
    } catch(e) {
      setError(e.status?e.message:'Unable to connect. Please try again.')
    } finally {setBusy(false)}
  }

  return <div className="auth-bg"><div className="wrap">
    <form className="panel auth" onSubmit={submit}>
      <div className="eyebrow">{signup?'Fan registration':'Fan access'}</div>
      <h1>{signup?'Join Krikbuzz':'Welcome back'}</h1>
      {registered&&<p role="status" style={{color:'#75ea99',marginBottom:'12px',fontSize:'14px'}}>Account created successfully! Please enter your email and password to log in.</p>}
      {resetDone&&<p role="status" style={{color:'#75ea99',marginBottom:'12px',fontSize:'14px'}}>Password updated successfully! Please log in with your new password.</p>}
      {signup&&<label htmlFor="auth-name">Full name<input id="auth-name" name="name" value={name} onChange={e=>setName(e.target.value)} required maxLength={60} autoComplete="name" placeholder="Your full name"/></label>}
      <label htmlFor="auth-email">Email<input id="auth-email" name="email" value={email} onChange={e=>setEmail(e.target.value)} required type="email" maxLength={254} autoComplete={signup?'email':'username'} placeholder="you@example.com"/></label>
      <label htmlFor="password">Password</label>
      <div className="relative">
        <input name="password" id="password" value={password} onChange={e=>setPassword(e.target.value)} required type={show?'text':'password'} minLength={6} autoComplete={signup?'new-password':'current-password'} placeholder={signup?'At least 6 characters':'Your password'}/>
        <button className="eye" type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button>
      </div>
      {signup&&<>
        <label htmlFor="confirm-password">Confirm password</label>
        <div className="relative">
          <input name="confirmPassword" id="confirm-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} required type={showConfirm?'text':'password'} minLength={6} autoComplete="new-password" placeholder="Re-enter your password"/>
          <button className="eye" type="button" aria-label={showConfirm?'Hide confirm password':'Show confirm password'} onClick={()=>setShowConfirm(!showConfirm)}>{showConfirm?<EyeOff size={19}/>:<Eye size={19}/>}</button>
        </div>
      </>}
      {!signup&&<div style={{textAlign:'right',marginTop:'10px'}}>
        <Link to="/forgot-password" style={{fontSize:'13px',color:'var(--gold)'}}>Forgot password?</Link>
      </div>}
      {error&&<p className="error" role="alert">{error}</p>}
      <button disabled={busy} className="btn w-full mt-6">{busy?'Please wait…':title}<ArrowRight size={18}/></button>
      <p className="mt-6 text-center">{signup?'Already a member? ':'New here? '}<Link state={signup?undefined:state} to={signup?'/login':'/signup'}>{signup?'Log in':'Sign up'}</Link></p>
    </form>
  </div></div>
}
