// Recovery when email isn't set up or the owner is locked out:
//   DATABASE_URL=... npm run reset-link -- someone@example.com https://your-site.example
import { createHash, randomBytes } from 'node:crypto'
import { closePool, ensureReady, getPool } from './db.js'
import { siteUrl, tokenLink } from './mail.js'

const [email, base = siteUrl()] = process.argv.slice(2)
if (!email || !base) { console.error('Usage: npm run reset-link -- <email> <site address>'); process.exit(1) }
await ensureReady()
const token = randomBytes(32).toString('base64url')
const { rowCount } = await getPool().query(`insert into app_auth.tokens (token_hash, user_id, kind, expires_at)
  select $1, id, 'reset', now() + interval '1 hour' from app_auth.users where lower(email) = lower($2)`, [createHash('sha256').update(token).digest('hex'), email])
console.log(rowCount ? `Works once, for an hour:\n${tokenLink('reset', token, base.replace(/\/+$/, ''))}` : 'No account uses that email.')
await closePool()
