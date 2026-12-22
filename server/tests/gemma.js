import {fact,grounded,prompt,output} from '../src/services/commentary.js'
import {generate,usage} from '../src/services/ai.js'
import {aiSettings} from '../src/config/settings.js'
import {setTimeout as sleep} from 'node:timers/promises'
if(!process.argv.includes('--free-project-confirmed'))process.exit(2)
const sample=[0,4,1,0,6,2,0,3].map((bat,i)=>fact({seq:i+1,bat,bowler:'Rehan Ali',striker:i%2?'Ishan Rao':'Arnav Shah',extraType:i===3?'wide':i===5?'noBall':null,dismissal:i===6?'bowled':null}))
for(const model of ['gemma-4-26b-a4b-it','gemma-4-31b-it']){
 for(const size of [3,4,6,8]){
  const before={...usage},start=Date.now(),batch=sample.slice(0,size)
  try{
   const lines=await generate('Rows are [seq,Bowler,Striker,outcome]. '+prompt,batch,output,{...aiSettings(true),AI_MODEL:model},fetch,'commentary')
   const ready=batch.filter(f=>lines.filter(l=>l.seq===f.seq).length===1&&grounded(f,lines.find(l=>l.seq===f.seq)?.text)).length
   console.log(model,size,Date.now()-start,usage.input-before.input,usage.output-before.output,ready)
  }catch(e){console.log(model,size,e.cause?.code||e.name);if(e.cause?.code)process.exit(1)}
  await sleep(2100)
 }
}
