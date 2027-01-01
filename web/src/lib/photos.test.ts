import { expect, it } from 'vitest'
import { fitWithin } from './photos'

it('fits photos in the size limit without stretching or enlarging', () => {
  expect(fitWithin(4032, 3024, 1600)).toEqual({ w: 1600, h: 1200 })
  expect(fitWithin(3024, 4032, 1600)).toEqual({ w: 1200, h: 1600 })
  expect(fitWithin(800, 600, 1600)).toEqual({ w: 800, h: 600 })
  expect(fitWithin(10000, 2, 1600)).toEqual({ w: 1600, h: 1 })
})
