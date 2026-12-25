import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,Link} from 'react-router-dom'
import {AuthProvider,Protected} from './context/Auth'
import {Layout} from './layouts/Layout'
import {LiveLayout} from './context/Live'
import {Arena,Champions,Profile} from './pages/Arena'
import {Insights} from './pages/Insights'
import {Chat} from './pages/Chat'
import {Home} from './pages/Home'
import {AuthForm} from './pages/AuthForm'
import {ForgotPassword} from './pages/ForgotPassword'
import {ResetPassword} from './pages/ResetPassword'
import {Dashboard,Account} from './pages/Dashboard'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import '@fontsource/barlow-condensed/latin-800.css'
import './styles/index.css'
import './styles/editorial.css'

if(import.meta.env.PROD && navigator.serviceWorker)
  navigator.serviceWorker.register('/sw.js').catch(()=>console.warn('Offline scorecard unavailable'))

createRoot(document.getElementById('root')).render(
  <StrictMode><BrowserRouter><AuthProvider>
    <a className="skip" href="#main">Skip to content</a>
    <Layout>
      <Routes>

        <Route path="/signup" element={<AuthForm key="signup" signup/>}/>
        <Route path="/login" element={<AuthForm key="login"/>}/>
        <Route path="/forgot-password" element={<ForgotPassword/>}/>
        <Route path="/reset-password" element={<ResetPassword/>}/>
        <Route element={<LiveLayout/>}>
          <Route path="/" element={<Home/>}/>
          <Route path="/predictions" element={<Arena full/>}/>
          <Route path="/leaderboard" element={<Champions full/>}/>
          <Route path="/chat" element={<Chat/>}/>
          <Route path="/insights" element={<Insights full/>}/>
          <Route path="/matches/demo" element={<Dashboard/>}/>
          <Route path="/profile" element={<Protected><Profile/></Protected>}/>
        </Route>
        <Route path="/admin" element={<Protected admin><Account admin/></Protected>}/>
        <Route path="*" element={<div className="wrap page"><div className="kicker">404 / Outside the field</div><h1 className="display">Page not found</h1><p>Check the address or return to the live match.</p><Link className="btn mt-5" to="/">Back home</Link></div>}/>
      </Routes>
    </Layout>
  </AuthProvider></BrowserRouter></StrictMode>
)
