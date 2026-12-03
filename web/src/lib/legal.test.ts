import { describe, expect, it } from 'vitest'
import { legalPageFromHash } from '../components/Legal'

describe('public pages', () => {
  it('reads the page from the hash', () => {
    expect(legalPageFromHash('#/privacy')).toBe('privacy')
    expect(legalPageFromHash('#/business')).toBe('business')
    expect(legalPageFromHash('#/nope')).toBeNull()
  })
})
