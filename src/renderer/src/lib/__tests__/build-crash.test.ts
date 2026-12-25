import { expect, it } from 'vitest'
import { isCrash } from '../build-crash'

it('tells a crash of the geometry module from an error of the builders’ own', () => {
  expect(isCrash(new WebAssembly.RuntimeError('memory access out of bounds'))).toBe(true)
  // What the module throws when it can't have the memory it asks for.
  expect(isCrash(5_246_024)).toBe(true)
  expect(isCrash(new RangeError('Array buffer allocation failed'))).toBe(true)
  expect(isCrash(new Error('Nothing is left of the bin after cutting its pockets.'))).toBe(false)
  expect(isCrash(new TypeError('pockets is not iterable'))).toBe(false)
})
