import { describe, expect, it } from 'vitest'
import { BLANK_RESTRICTION, fromRestrictionForm, toRestrictionForm, viewOf, type PropaneRestriction } from './propane'

const row: PropaneRestriction = {
  id: '1', name: 'Harbor Tunnel', kind: 'tunnel', state: 'MD', lat: 39.256, lng: -76.59, radius_m: 1500,
  rule: 'No propane.', source_url: 'https://mdta.maryland.gov/', verified_at: null, active: true,
}
const ok = { ...toRestrictionForm(row) }

describe('propane restriction form', () => {
  it('round-trips a row without nudging its reach', () => {
    const { row: saved, err } = fromRestrictionForm(toRestrictionForm(row), row)
    expect(err).toBeNull()
    const { id: _id, verified_at: _v, active: _a, ...columns } = row
    expect(saved).toEqual(columns)
  })
  it('converts a changed reach from miles', () => {
    expect(fromRestrictionForm({ ...ok, radiusMi: 2 }, row).row?.radius_m).toBe(3219)
  })
  it('tidies text and empties', () => {
    expect(fromRestrictionForm({ ...ok, state: ' va ', sourceUrl: ' ' }).row).toMatchObject({ state: 'VA', source_url: null })
  })
  it('explains what is missing', () => {
    expect(fromRestrictionForm(BLANK_RESTRICTION).err).toMatch(/name/)
    expect(fromRestrictionForm({ ...ok, rule: ' ' }).err).toMatch(/rule/)
    expect(fromRestrictionForm({ ...ok, spot: null }).err).toMatch(/pin/)
    expect(fromRestrictionForm({ ...ok, radiusMi: 13 }).err).toMatch(/Reach/)
    expect(fromRestrictionForm({ ...ok, radiusMi: NaN }).err).toMatch(/Reach/)
  })
  it('only accepts web addresses as a source', () => {
    for (const sourceUrl of ['javascript:alert(1)', 'mdta.maryland.gov', 'https:nope'])
      expect(fromRestrictionForm({ ...ok, sourceUrl }).err).toMatch(/web address/)
  })
  it('sorts rows into views', () => {
    expect(viewOf(row)).toBe('check')
    expect(viewOf({ ...row, verified_at: '2026-12-25' })).toBe('verified')
    expect(viewOf({ ...row, verified_at: '2026-12-25', active: false })).toBe('off')
  })
})
