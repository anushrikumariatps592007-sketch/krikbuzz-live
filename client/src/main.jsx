import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,Link} from 'react-router-dom'
import {AuthProvider,Protected} from './context/Auth'
import {Header} from './layouts/Header'
import {Home} from './pages/Home'
import {AuthForm} from './pages/AuthForm'
import {Dashboard,Account} from './pages/Dashboard'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import './styles/index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode><BrowserRouter><AuthProvider>
    <a className="skip" href="#main">Skip to content</a>
    <Header/>
    <main id="main">
      <Routes>
        <Route path="/" element={<Home/>}/>
        <Route path="/signup" element={<AuthForm key="signup" signup/>}/>
        <Route path="/login" element={<AuthForm key="login"/>}/>
        <Route path="/matches/demo" element={<Dashboard/>}/>
        <Route path="/profile" element={<Protected><Account/></Protected>}/>
        <Route path="/admin" element={<Protected admin><Account admin/></Protected>}/>
        <Route path="*" element={<div className="wrap page"><h1>Page not found</h1><Link className="btn mt-5" to="/">Back home</Link></div>}/>
      </Routes>
    </main>
  </AuthProvider></BrowserRouter></StrictMode>
)
