import {mkdir} from 'node:fs/promises'
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import {start} from './main.js'
import {settings} from './config/settings.js'
import {resolve} from 'node:path'

let local
try {
  if (!process.env.MONGODB_URI) {
    const dbPath = resolve('.local/mongo')
    await mkdir(dbPath,{recursive:true})
    local = await MongoMemoryReplSet.create({
      replSet:{name:'krikbuzz',count:1,storageEngine:'wiredTiger',ip:'127.0.0.1'},
      instanceOpts:[{dbPath,port:27027,launchTimeout:60000,args:['--oplogSize','128']}]
    })
  }
  await start(settings(true),process.env.MONGODB_URI || local.getUri('krikbuzz'),()=>local?.stop({doCleanup:false}))
} catch (error) {
  console.error('Dev startup failed:', process.env.MONGODB_URI ? 'Check MongoDB and environment settings' : error.message)
  await local?.stop({doCleanup:false})
  process.exit(1)
}
