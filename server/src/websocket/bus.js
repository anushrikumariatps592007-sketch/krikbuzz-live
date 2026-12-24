import {createClient} from 'redis'
import {randomUUID} from 'node:crypto'

// Local delivery never waits on Redis. Only authenticated infrastructure can publish.
export function bridge(local,url,channel='krikbuzz:v1'){
  if(!url)return local
  const id=randomUUID()
  const pub=createClient({url,disableOfflineQueue:true,socket:{connectTimeout:2000}})
  const sub=pub.duplicate()
  let received=0
  for(const c of [pub,sub]) c.on('error',()=>{})
  const methods=['publish','publishChat','publishCommentary']
  const ready=Promise.all([pub.connect(),sub.connect().then(()=>sub.subscribe(channel,raw=>{
    try{
      const e=JSON.parse(raw)
      if(e.id===id||!methods.includes(e.kind)||!Array.isArray(e.args))return
      local[e.kind](...e.args)
      received++
    }catch{/* Invalid notifications are ignored. MongoDB remains authoritative. */}
  }))]).then(()=>true,()=>false)
  const send=kind=>(...args)=>{
    local[kind](...args)
    if(pub.isReady)void pub.publish(channel,JSON.stringify({id,kind,args})).catch(()=>{})
  }
  return {...Object.fromEntries(methods.map(k=>[k,send(k)])),ready,
    received:()=>received,async close(){
      for(const c of [pub,sub])if(c.isOpen)c.destroy()
      await local.close()
    }}
}
