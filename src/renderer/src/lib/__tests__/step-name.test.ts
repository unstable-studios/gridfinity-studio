import { describe, it, expect } from 'vitest'
import { stepName, withStepName } from '../step-name'

describe('withStepName', () => {
  it('names the step only while the change is made, inner names first', () => {
    const seen: Array<string | null> = []
    withStepName('Outer', () => {
      seen.push(stepName())
      withStepName('Inner', () => seen.push(stepName()))
      seen.push(stepName())
    })
    expect(seen).toEqual(['Outer', 'Inner', 'Outer'])
    expect(stepName()).toBeNull()
  })

  it('drops the name when the change throws', () => {
    expect(() =>
      withStepName('Broken', () => {
        throw new Error('no')
      })
    ).toThrow('no')
    expect(stepName()).toBeNull()
  })
})
