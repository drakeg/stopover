// Refuses passwords known from other sites' breaches, using Have I Been Pwned's free range search.
// Only the first 5 characters of the password's SHA-1 leave the server, never the password or who
// is asking. If the service can't be reached the password is allowed: sign-up must not depend on it.
import { createHash } from 'node:crypto'
import { ApiError } from './error.js'

export async function isLeaked(password) {
  const hash = createHash('sha1').update(password).digest('hex').toUpperCase()
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'Stopover' }, signal: AbortSignal.timeout(2000),
    })
    if (!res.ok) return false
    // Padding rows, which hide how many real matches there are, have a count of 0.
    return (await res.text()).split('\n').some((line) => {
      const [rest, count] = line.trim().split(':')
      return rest === hash.slice(5) && Number(count) > 0
    })
  } catch { return false }
}

export async function refuseLeaked(password) {
  if (await isLeaked(password)) {
    throw new ApiError(400, 'leaked_password', 'That password has shown up in a data breach on another site, so it’s easy to guess. Choose a different one.')
  }
}
