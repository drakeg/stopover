// Password hashing with Node's built-in scrypt. bcrypt is read-only, for accounts
// brought over from another system; those are rehashed at the next sign-in.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import bcrypt from 'bcryptjs'

const scrypt = promisify(scryptCb)
const LOG_N = 15, R = 8, P = 3, LEN = 32
const derive = (pw, salt, n, r, p) => scrypt(pw.normalize('NFKC'), salt, LEN, { N: 2 ** n, r, p, maxmem: 256 * 2 ** n * r })

export async function hashPassword(pw) {
  const salt = randomBytes(16)
  const key = await derive(pw, salt, LOG_N, R, P)
  return ['scrypt', LOG_N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export const needsRehash = (stored) => !stored?.startsWith(`scrypt$${LOG_N}$${R}$${P}$`)

const dummy = hashPassword(randomBytes(16).toString('hex'))

// Unknown accounts still cost one hash, so response time doesn't reveal who has an account.
export async function verifyPassword(pw, stored) {
  if (stored?.startsWith('$2')) return bcrypt.compare(pw, stored)
  const valid = stored?.startsWith('scrypt$')
  const [, n, r, p, salt, key] = (valid ? stored : await dummy).split('$')
  const got = await derive(pw, Buffer.from(salt, 'base64url'), +n, +r, +p)
  return timingSafeEqual(got, Buffer.from(key, 'base64url')) && Boolean(valid)
}
