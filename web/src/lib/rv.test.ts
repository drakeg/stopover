import { describe, expect, it } from 'vitest'
import { describe as describeRv, fromForm, routingAlerts, toForm, toVehicle, type RoutingStat, type RvProfile } from './rv'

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

describe('routing alerts', () => {
  const stat = (o: Partial<RoutingStat>): RoutingStat =>
    ({ fn: 'route', provider: 'stadia', calls: 100, errors: 0, fallbacks: 0, p50_ms: 300, p95_ms: 800, credits: 100, ...o })
  it('stays quiet when healthy or too few calls', () => {
    expect(routingAlerts([stat({}), stat({ calls: 5, errors: 5 })])).toEqual([])
  })
  it('flags errors, fallbacks and slowness', () => {
    expect(routingAlerts([stat({ errors: 10, fallbacks: 30, p95_ms: 4000 })])).toEqual([
      'route via stadia: 10% errors',
      'route via stadia: 30% fell back to free services',
      'route via stadia: slow (p95 4000 ms)',
    ])
  })
})
