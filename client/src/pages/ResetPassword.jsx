import {useState} from 'react'
import {Link,useSearchParams} from 'react-router-dom'
import {ArrowRight,Eye,EyeOff} from 'lucide-react'
import {api} from '../services/api'

export function ResetPassword(){
  const [params]=useSearchParams()
  const token=params.get('token')||''
  const [password,setPassword]=useState('')
  const [confirmPassword,setConfirmPassword]=useState('')
  const [show,setShow]=useState(false)
  const [showConfirm,setShowConfirm]=useState(false)
  const [busy,setBusy]=useState(false)
  const [done,setDone]=useState(false)
  const [error,setError]=useState('')

  async function submit(event){
    event.preventDefault()
    if(!token)return setError('Missing reset token. Please request a new reset link.')
    if(!password||password.length<6||new TextEncoder().encode(password).length>72){
      return setError('Password must be 6 characters minimum and up to 72 bytes.')
    }
    if(password!==confirmPassword){
      return setError('Passwords do not match.')
    }
    setBusy(true)
    setError('')
    try{
      await api('auth/reset-password',{body:{token,password}})
      setPassword('')
      setConfirmPassword('')
      setDone(true)
    }catch(e){
      setError(e.status?e.message:'Unable to connect. Please try again.')
    }finally{
      setBusy(false)
    }
  }

  return <div className="auth-bg"><div className="wrap">
    <form className="panel auth" onSubmit={submit}>
      <div className="eyebrow">Account recovery</div>
      <h1>Reset password</h1>
      {done?<>
        <p role="status" style={{color:'#75ea99',marginTop:'12px',fontSize:'14px'}}>Your password has been updated and all previous sessions have been signed out.</p>
        <Link className="btn w-full mt-6" to="/login?reset=1">Return to Login<ArrowRight size={18}/></Link>
      </>:<>
        <label htmlFor="rp-password">New password</label>
        <div className="relative">
          <input id="rp-password" name="password" type={show?'text':'password'} required minLength={6} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/>
          <button className="eye" type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button>
        </div>
        <label htmlFor="rp-confirm">Confirm new password</label>
        <div className="relative">
          <input id="rp-confirm" name="confirmPassword" type={showConfirm?'text':'password'} required minLength={6} autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Re-enter new password"/>
          <button className="eye" type="button" aria-label={showConfirm?'Hide confirm password':'Show confirm password'} onClick={()=>setShowConfirm(!showConfirm)}>{showConfirm?<EyeOff size={19}/>:<Eye size={19}/>}</button>
        </div>
        {!token&&<p className="error" role="alert">Invalid or missing reset link. Please request a new one.</p>}
        {error&&<p className="error" role="alert">{error}</p>}
        <button disabled={busy||!token} className="btn w-full mt-6">{busy?'Updating…':'Reset Password'}<ArrowRight size={18}/></button>
        <p className="mt-6 text-center"><Link to="/login">Back to login</Link></p>
      </>}
    </form>
  </div></div>
}
