import {existsSync,readFileSync} from 'node:fs'
import {parse} from 'dotenv'
import {generate,moderate} from '../services/ai.js'
import 'dotenv/config'
import { randomBytes } from 'node:crypto'

// Windows shells can inherit a stale key. Only local development gives
// explicitly saved, nonempty provider settings priority over shell variables.
export function aiSettings(dev,env=process.env,file=new URL('../../.env',import.meta.url)){
  const local=dev&&existsSync(file)?parse(readFileSync(file)):{}
  const keys=['AI_PROVIDER','AI_MODEL','GEMINI_API_KEY','AI_TIMEOUT_MS']
  return Object.fromEntries(keys.map(k=>[k,local[k]?.trim()||env[k]]))
}

export function settings(dev = false) {
  const env = process.env
  const ai=aiSettings(dev)
  const secret = env.JWT_SECRET || (dev && randomBytes(48).toString('hex'))
  if (!secret || Buffer.byteLength(secret) < 32) throw Error('Set a strong JWT_SECRET of at least 32 bytes')
  return {
    model:ai.AI_MODEL,
    redisUrl:env.REDIS_URL,redisChannel:env.REDIS_CHANNEL||undefined,disableWorker:env.DISABLE_AI_WORKER==='1',
    commentaryLimit:/^\d+$/.test(env.COMMENTARY_BATCHES_PER_DAY)?Number(env.COMMENTARY_BATCHES_PER_DAY):200,
    generate:(lane,system,input,schema)=>generate(system,input,schema,ai,fetch,lane),
    moderate:text=>moderate(text,ai),
    port: Number(env.PORT || 4000),
    origin: env.PUBLIC_ORIGIN || 'http://localhost:5173',
    secret,
    issuer: env.JWT_ISSUER || 'krikbuzz',
    audience: env.JWT_AUDIENCE || 'krikbuzz-web'
  }
}
