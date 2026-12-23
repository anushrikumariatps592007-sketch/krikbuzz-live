import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {bridge} from '../../src/websocket/bus.js'

test('Redis connection refusal does not block local broadcasts or shutdown',async()=>{
  const portCheck=createServer().listen(0,'127.0.0.1')
  await once(portCheck,'listening')
  const {port}=portCheck.address()
  portCheck.close()
  await once(portCheck,'close')
  const seen=[]
  const local={publish:b=>seen.push(b.seq),close:()=>seen.push('closed')}
  assert.equal(bridge(local),local)
  const bus=bridge(local,'redis://127.0.0.1:'+port)
  bus.publish({seq:1})
  await new Promise(resolve=>setTimeout(resolve,120))
  bus.publish({seq:2})
  await bus.close()
  assert.deepEqual(seen,[1,2,'closed'])
})
