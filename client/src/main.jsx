import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,Link} from 'react-router-dom'
import {AuthProvider,Protected} from './context/Auth'
import {Header} from './layouts/Header'
import {LiveLayout} from './context/Live'
import {Arena,Champions,Profile} from './pages/Arena'
import {Insights} from './pages/Insights'
import {Home} from './pages/Home'
import {AuthForm} from './pages/AuthForm'
import {Dashboard,Account} from './pages/Dashboard'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import '@fontsource/barlow-condensed/latin-800.css'
import './styles/index.css'
import './styles/editorial.css'

createRoot(document.getElementById('root')).render(
  <StrictMode><BrowserRouter><AuthProvider>
    <a className="skip" href="#main">Skip to content</a>
    <Header/>
    <main id="main">
      <Routes>

        <Route path="/signup" element={<AuthForm key="signup" signup/>}/>
        <Route path="/login" element={<AuthForm key="login"/>}/>
        <Route element={<LiveLayout/>}>
          <Route path="/" element={<Home/>}/>
          <Route path="/predictions" element={<Arena full/>}/>
          <Route path="/leaderboard" element={<Champions full/>}/>
          <Route path="/insights" element={<Insights full/>}/>
          <Route path="/matches/demo" element={<Dashboard/>}/>
          <Route path="/profile" element={<Protected><Profile/></Protected>}/>
        </Route>
        <Route path="/admin" element={<Protected admin><Account admin/></Protected>}/>
        <Route path="*" element={<div className="wrap page"><h1>Page not found</h1><Link className="btn mt-5" to="/">Back home</Link></div>}/>
      </Routes>
    </main>
  </AuthProvider></BrowserRouter></StrictMode>
)
