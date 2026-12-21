import {defineConfig} from '@playwright/test'

export default defineConfig({
  testDir:'./client/tests',
  workers:1,
  use:{baseURL:'http://localhost:5173',channel:'chrome'},
  reporter:'list'
})
