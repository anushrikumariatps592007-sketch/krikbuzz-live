import {randomUUID} from 'node:crypto'
process.env.QA_ADMIN??=randomUUID()
import {defineConfig} from '@playwright/test'

export default defineConfig({
  testDir:'./client/tests',
  workers:1,
  ...(process.env.LIVE_CHAT_TEST==='1'?{testMatch:'**/live-chat.spec.js'}:{}),
  webServer:{command:'node server/tests/browser.js',url:'http://localhost:5184/api/health',timeout:90000},
  use:{baseURL:'http://localhost:5184',channel:process.env.CODESPACES==='true'?undefined:'chrome'},
  reporter:'list'
})
