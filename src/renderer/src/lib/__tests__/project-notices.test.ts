import { describe, expect, it, vi } from 'vitest'
import { toast } from '@unstable-studios/ui'
import { notifyOpenFailed } from '../project-notices'
import { formatValidationErrors } from '../../../../shared/validation/project-validator'

vi.mock('@unstable-studios/ui', () => ({ toast: { error: vi.fn() } }))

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
