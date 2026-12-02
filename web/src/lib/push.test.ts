import { describe, expect, it } from 'vitest'
import { base64UrlToBytes, VAPID_PUBLIC_KEY } from './push'

describe('push', () => {
  it('decodes the VAPID public key to an uncompressed P-256 point', () => {
    const k = base64UrlToBytes(VAPID_PUBLIC_KEY)
    expect(k.length).toBe(65)
    expect(k[0]).toBe(4)
  })
  it('handles url-safe characters and missing padding', () => {
    expect(Array.from(base64UrlToBytes('-_8'))).toEqual([251, 255])
  })
})
