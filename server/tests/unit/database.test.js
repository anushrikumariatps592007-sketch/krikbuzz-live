import test from 'node:test'
import assert from 'node:assert/strict'
import {connectDatabase,connectionOptions} from '../../src/config/database.js'

const uri='mongodb+srv://cluster.example.invalid/krikbuzz_dev?retryWrites=true&w=majority'
test('SRV requires a database and secure TLS',()=>{
  assert.equal(connectionOptions(uri).tls,true)
  assert.throws(()=>connectionOptions(uri+'&tls=false'))
  assert.throws(()=>connectionOptions(uri.replace('krikbuzz_dev','')))
  assert.equal(connectionOptions('mongodb://127.0.0.1:27027/local').tls,undefined)
})
test('retry discovery only, reject standalone and auth failure',async()=>{
  let calls=0
  const hello={setName:'rs',isWritablePrimary:true,logicalSessionTimeoutMinutes:30}
  const db={connection:{db:{command:async()=>hello}},disconnect:async()=>{},connect:async()=>{
    if(++calls<3)throw Object.assign(Error(),{name:'MongoNetworkError'})
  }}
  await connectDatabase(uri,db,async()=>{})
  assert.equal(calls,3)
  delete hello.setName
  await assert.rejects(connectDatabase(uri,db),/replica set/)
  db.connect=async()=>{throw Error('auth')}
  await assert.rejects(connectDatabase(uri,db,()=>assert.fail()),/auth/)
})
