import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import mongoose from 'mongoose'
import {MongoMemoryServer} from 'mongodb-memory-server-core'
import request from 'supertest'
import jwt from 'jsonwebtoken'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createApp} from '../../src/app.js'
import {User} from '../../src/models/User.js'
import {settings} from '../../src/config/settings.js'

let mongo
const config={...settings(true),secret:randomBytes(32).toString('hex')}
const api=request(createApp(config))
const signup='/api/auth/signup', login='/api/auth/login', me='/api/auth/me', admin='/api/admin/status'
const credentials={email:'fan@example.com',password:randomBytes(12).toString('hex')}
const input={...credentials,name:'Mira'}
const bearer=token=>'Bearer '+token
before(async()=>{
  mongo=await MongoMemoryServer.create({instance:{launchTimeout:60000}})
  await mongoose.connect(mongo.getUri('auth_test'))
  await User.init()
})
after(async()=>{await mongoose.disconnect();await mongo?.stop()})

test('health contract',async()=>{await api.get('/api/health').expect(200,{status:'ok'})})
test('reject malformed, unsafe and privileged signup data',async()=>{
  for(const change of [{role:'admin'},{name:' '},{email:{$gt:''}},{password:'x'},{email:'bad'},{password:'🙂'.repeat(19)}])
    await api.post(signup).send({...input,...change}).expect(400)
  assert.equal(await User.countDocuments(),0)
})
test('race normalized emails, hash password and return only safe fan fields',async()=>{
  const results=await Promise.all([input,{...input,email:' FAN@example.com '}].map(data=>api.post(signup).send(data)))
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409])
  const {token,user}=results.find(r=>r.status===201).body
  assert.deepEqual(Object.keys(user).sort(),['email','id','name','role'])
  assert.equal(user.role,'fan')
  const saved=await User.findById(user.id).select('+passwordHash')
  assert.notEqual(saved.passwordHash,input.password)
  assert.match(saved.passwordHash,/^\$2/)
  await api.get(me).set('Authorization',bearer(token)).expect(200,{user})
  await api.get(admin).set('Authorization',bearer(token)).expect(403)
})
test('login, missing token, invalid password and malformed token',async()=>{
  await api.post(login).send(credentials).expect(200)
  await api.post(login).send({...credentials,password:'wrong-pass'}).expect(401)
  await api.post(login).send({email:'wrong'}).expect(400)
  await api.get(me).expect(401)
  await api.get(admin).set('Authorization','Bearer invalid').expect(401)
})
test('expired JWT, role change, admin access and deactivation',async()=>{
  const first=(await api.post(login).send(credentials)).body
  const expired=jwt.sign({sub:first.user.id,role:'fan',version:0},config.secret,{issuer:config.issuer,audience:config.audience,expiresIn:-1})
  await api.get(me).set('Authorization',bearer(expired)).expect(401)
  await User.updateOne({email:input.email},{role:'admin'})
  await api.get(admin).set('Authorization',bearer(first.token)).expect(401)
  const current=(await api.post(login).send(credentials)).body
  await api.get(admin).set('Authorization',bearer(current.token)).expect(200)
  await User.updateOne({email:input.email},{active:false})
  await api.get(admin).set('Authorization',bearer(current.token)).expect(401)
})
test('rate limits repeated invalid logins',async()=>{
  const isolated=request(createApp(config))
  for(let i=0;i<20;i++) await isolated.post(login).send({}).expect(400)
  await isolated.post(login).send({}).expect(429)
})
test('account throttle normalizes email',async()=>{
  const isolated=request(createApp(config))
  for(let i=0;i<5;i++) await isolated.post(login).send({email:credentials.email}).expect(400)
  await isolated.post(login).send({email:credentials.email.toUpperCase()}).expect(429)
})
test('operator provisioning creates an admin and refuses duplicate ownership', async()=>{
  const email='operator@example.test',password=randomBytes(20).toString('hex')
  const provision=()=>promisify(execFile)(process.execPath,['src/admin.js'],{
    env:{...process.env,MONGODB_URI:mongo.getUri('auth_test'),ADMIN_EMAIL:email,ADMIN_PASSWORD:password}
  })
  await provision()
  await assert.rejects(provision())
  const {body}=await api.post(login).send({email,password}).expect(200)
  assert.equal(body.user.role,'admin')
  await api.get(admin).set('Authorization',bearer(body.token)).expect(200)
})
