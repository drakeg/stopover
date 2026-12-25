import { describe, expect, it } from 'vitest'
import { describe as describeRv, fromForm, toForm, toVehicle, type RvProfile } from './rv'

const profile: RvProfile = {
  id: '1', name: 'Fifth wheel', height_m: 4.11, width_m: 2.59, length_m: 16.76, weight_t: 14.52, propane: true, is_default: true,
}

describe('rv profiles', () => {
  it('converts a stored profile to the form and back', () => {
    const f = toForm(profile)
    expect(f).toMatchObject({ heightFt: 13.5, widthFt: 8.5, lengthFt: 55, weightLb: 32011 })
    const { row, err } = fromForm(f)
    expect(err).toBeNull()
    expect(row.height_m).toBe(4.11)
  })
  it('rejects a blank name and impossible sizes', () => {
    expect(fromForm({ ...toForm(profile), name: ' ' }).err).toMatch(/name/)
    expect(fromForm({ ...toForm(profile), heightFt: 20 }).err).toMatch(/Height/)
  })
  it('builds the vehicle the router expects', () => {
    expect(toVehicle(profile)).toEqual({ heightM: 4.11, widthM: 2.59, lengthM: 16.76, weightT: 14.52, propane: true })
  })
  it('describes a rig in US units', () => {
    expect(describeRv(profile)).toBe('13.5 ft tall · 55 ft long · 32,011 lb · propane')
  })
})
