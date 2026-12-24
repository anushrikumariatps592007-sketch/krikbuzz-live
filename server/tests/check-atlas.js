// Run from server/. No application models, indexes, worker or simulator.
import 'dotenv/config'
import mongoose from 'mongoose'
import {connectDatabase} from '../src/config/database.js'

try{
  const uri=process.env.MONGODB_URI
  if(!uri?.startsWith('mongodb+srv://')||!new URL(uri).hostname.endsWith('.mongodb.net'))throw Error()
  await connectDatabase(uri)
  const db=mongoose.connection.db
  await db.command({ping:1})
  await mongoose.connection.transaction(async session=>{
    await db.collection('matches').findOne({_id:'demo'},{session,projection:{_id:1}})
  },{readConcern:{level:'snapshot'}})
  console.log('Atlas primary, authenticated ping and snapshot transaction read passed.')
}catch(e){
  console.error('Atlas check failed. Check URI, DNS, access list, TLS and database role.',e.name,Number.isInteger(e.code)?e.code:'')
  process.exitCode=1
}finally{await mongoose.disconnect()}
