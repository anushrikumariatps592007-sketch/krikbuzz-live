import mongoose from 'mongoose'
import {setTimeout as sleep} from 'node:timers/promises'

export function connectionOptions(uri){
  if(!uri)throw Error('Missing MONGODB_URI')
  const options={serverSelectionTimeoutMS:8000,maxPoolSize:15}
  if(uri.startsWith('mongodb+srv://')){
    const address=new URL(uri)
    if(!/^\/[a-zA-Z0-9_-]{1,38}$/.test(address.pathname)||
      [...address.searchParams].some(([key,value])=>
        /^(tls|ssl)$/i.test(key)?value!=='true':/^(tlsInsecure|tlsAllowInvalidCertificates|tlsAllowInvalidHostnames|directConnection)$/i.test(key))){
      throw Error('Check database name and TLS options')
    }
    options.tls=true
  }
  return options
}

// Retry discovery only. Never replay application writes or switch databases.
export async function connectDatabase(uri,db=mongoose,wait=sleep){
  const options=connectionOptions(uri)
  for(let attempt=1;attempt<=3;attempt++){
    try{
      await db.connect(uri,options)
      const hello=await db.connection.db.command({hello:1})
      if(!hello.setName||!hello.isWritablePrimary||hello.logicalSessionTimeoutMinutes==null)
        throw Error('A writable replica set with sessions is required')
      return
    }catch(error){
      await db.disconnect()
      if(attempt===3||!['MongoServerSelectionError','MongooseServerSelectionError','MongoNetworkError'].includes(error.name))throw error
      await wait(1000*attempt)
    }
  }
}
