import { describe, expect, it, vi } from 'vitest'
import { toast } from '@unstable-studios/ui'
import { notifyDividersRemoved, notifyOpenFailed } from '../project-notices'
import { formatValidationErrors } from '../../../../shared/validation/project-validator'

vi.mock('@unstable-studios/ui', () => ({ toast: { error: vi.fn(), info: vi.fn() } }))

describe('notifyOpenFailed', () => {
  it('says a file over the limits is sound, what to change, and the first limit passed', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const detail = formatValidationErrors([
      {
        field: 'patterns[0]',
        message: 'A pattern is nested 5 deep. The most is 4.',
        overLimit: true
      }
    ])

    notifyOpenFailed('over-limits', detail)

    expect(toast.error).toHaveBeenCalledWith('Couldn’t open that file', {
      description:
        'Its patterns go past what Gridfinity Studio can open. Change them in the file to fit, then open it again. Details: patterns[0]: A pattern is nested 5 deep. The most is 4.',
      id: 'open-failed',
      duration: Infinity
    })
  })
})

describe('notifyDividersRemoved', () => {
  type Names = Array<string | undefined>
  it.each<[string, Names, Names, string]>([
    ['one by name', ['Divider 1'], [], 'Divider 1 was removed'],
    ['several by name', ['Left', 'Right'], [], 'Left and Right were removed'],
    ['one with no name', [undefined], [], 'A divider was removed'],
    ['how many when any has no name', ['Left', undefined], [], '2 dividers were removed'],
    ['one that lost a part', [], ['Divider 1'], 'Part of Divider 1 was removed'],
    ['several that lost a part', [], ['Left', undefined], 'Parts of 2 dividers were removed'],
    ['both kinds', ['Left'], [undefined], 'Left and part of a divider were removed']
  ])('names %s', (_which, whole, parts, title) => {
    notifyDividersRemoved(whole, parts)
    expect(toast.info).toHaveBeenLastCalledWith(
      title,
      expect.objectContaining({ description: expect.stringContaining('beside a cut') })
    )
  })
})
