import mongoose from 'mongoose'
import {createApp} from './app.js'
import {settings} from './config/settings.js'
import {User} from './models/User.js'
import {pathToFileURL} from 'node:url'

export async function start(config,uri,cleanup) {
  if (!uri) throw Error('Missing MONGODB_URI')
  await mongoose.connect(uri,{serverSelectionTimeoutMS:8000})
  await User.init()
  const server = createApp(config).listen(config.port, '127.0.0.1',()=>{
    console.log('API listening on http://127.0.0.1:'+config.port)
  })
  const stop = () => server.close(async ()=>{
    await mongoose.disconnect()
    await cleanup?.()
  })
  process.once('SIGTERM',stop)
  process.once('SIGINT',stop)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  start(settings(),process.env.MONGODB_URI).catch(()=>{
    console.error('Startup failed. Check configuration and MongoDB access.')
    process.exit(1)
  })
}
