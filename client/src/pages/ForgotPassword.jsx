import {useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,Mail} from 'lucide-react'
import {api} from '../services/api'

export function ForgotPassword(){
  const [email,setEmail]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')

  async function submit(event){
    event.preventDefault()
    const clean=email.trim()
    if(!clean)return setError('Enter your registered email address.')
    setBusy(true)
    setError('')
    setMessage('')
    try{
      const res=await api('auth/forgot-password',{body:{email:clean}})
      setMessage(res.message||'If an account exists for that email, a reset link has been sent.')
      setEmail('')
    }catch(e){
      setError(e.status?e.message:'Unable to connect. Please try again.')
    }finally{
      setBusy(false)
    }
  }

  return <div className="auth-bg"><div className="wrap">
    <form className="panel auth" onSubmit={submit}>
      <div className="eyebrow">Account recovery</div>
      <h1>Forgot password</h1>
      <p style={{fontSize:'14px',marginBottom:'16px'}}>Enter your registered email address and we will send you a single-use reset link valid for 15 minutes.</p>
      <label htmlFor="fp-email">Email
        <input id="fp-email" name="email" type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com"/>
      </label>
      {error&&<p className="error" role="alert">{error}</p>}
      {message&&<p role="status" style={{color:'#75ea99',marginTop:'16px',fontSize:'14px'}}><Mail size={15} style={{display:'inline',marginRight:'6px',verticalAlign:'middle'}}/>{message}</p>}
      <button disabled={busy} className="btn w-full mt-6">{busy?'Sending…':'Send Reset Link'}<ArrowRight size={18}/></button>
      <p className="mt-6 text-center"><Link to="/login">Back to login</Link></p>
    </form>
  </div></div>
}
