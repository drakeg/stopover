import { describe, expect, it } from 'vitest'
import { base64UrlToBytes } from './push'

describe('push', () => {
  it('decodes the VAPID public key to an uncompressed P-256 point', () => {
    const k = base64UrlToBytes('BBzVq7G_-hrPHMogvgWiT5_BZPKpJuI-05nN9LRvkpf2W8N6XXvmdjVdU2Uh0t47G0IjT_0YzOJ8QtRZkGLLaYI')
    expect(k.length).toBe(65)
    expect(k[0]).toBe(4)
  })
  it('handles url-safe characters and missing padding', () => {
    expect(Array.from(base64UrlToBytes('-_8'))).toEqual([251, 255])
  })
})
