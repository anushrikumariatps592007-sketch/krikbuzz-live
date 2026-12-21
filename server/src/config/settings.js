import 'dotenv/config'
import { randomBytes } from 'node:crypto'

export function settings(dev = false) {
  const env = process.env
  const secret = env.JWT_SECRET || (dev && randomBytes(48).toString('hex'))
  if (!secret || Buffer.byteLength(secret) < 32) throw Error('Set a strong JWT_SECRET of at least 32 bytes')
  return {
    port: Number(env.PORT || 4000),
    origin: env.PUBLIC_ORIGIN || 'http://localhost:5173',
    secret,
    issuer: env.JWT_ISSUER || 'krikbuzz',
    audience: env.JWT_AUDIENCE || 'krikbuzz-web'
  }
}
