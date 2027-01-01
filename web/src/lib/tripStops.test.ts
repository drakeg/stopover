import { describe, expect, it } from 'vitest'
import type { Stop } from './geo'
import { filterStops, moveStop, orderStops, stopTypes } from './tripStops'

const stop = (id: string, category: string | null = null) => ({ place: { id, category }, offRouteMi: 0, milesFromStart: 0 }) as unknown as Stop
const ids = (s: Stop[]) => s.map((x) => x.place.id).join('')
const abcd = [stop('a', 'Food'), stop('b', 'Museum'), stop('c', 'Food'), stop('d')]

describe('trip stops', () => {
  it('counts and filters types; no type counts as Other', () => {
    expect(stopTypes(abcd)).toEqual([{ type: 'Food', count: 2 }, { type: 'Museum', count: 1 }, { type: 'Other', count: 1 }])
    expect(ids(filterStops(abcd, new Set()))).toBe('abcd')
    expect(ids(filterStops(abcd, new Set(['Food', 'Other'])))).toBe('acd')
  })
  it('moves a stop past its neighbour on screen, leaving hidden ones alone', () => {
    expect(moveStop(abcd, abcd, 'b', 1).join('')).toBe('acbd')
    expect(moveStop(abcd, filterStops(abcd, new Set(['Food'])), 'c', -1).join('')).toBe('cbad')
    expect(moveStop(abcd, abcd, 'a', -1).join('')).toBe('abcd')
    expect(moveStop(abcd, abcd, 'd', 1).join('')).toBe('abcd')
  })
  it('keeps the chosen order when stops appear or disappear', () => {
    expect(ids(orderStops(abcd, null))).toBe('abcd')
    expect(ids(orderStops(abcd, ['c', 'a']))).toBe('cdab')
    expect(ids(orderStops([abcd[0], abcd[2]], ['c', 'b', 'a']))).toBe('ca')
    expect(ids(orderStops(abcd, ['d', 'c', 'b']))).toBe('adcb')
  })
})
