import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@unstable-studios/ui'
import {
  notifyAutoDepthsKept,
  notifyBaseplateMoveRefused,
  notifyDefaultsLimited,
  notifySaveFailed,
  notifyDividersRemoved,
  notifyPatternsUnlocked,
  notifyBinTooLarge,
  notifyImported,
  notifyNoRoomForBaseplates,
  notifyNotOnPlates,
  notifyOpenFailed,
  notifyOverBinLimits,
  notifySvgNotImported
} from '../project-notices'
import { formatValidationErrors } from '../../../../shared/validation/project-validator'

vi.mock('@unstable-studios/ui', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() }
}))

beforeEach(() => vi.clearAllMocks())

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

describe('bins past the size limit', () => {
  it('says which bins are, and what happens to them', () => {
    const description =
      'The most is 100 × 100 units, 1,000 units high. A larger bin keeps its size, and can be made smaller but not larger.'
    notifyOverBinLimits(['Tray'])
    expect(toast.warning).toHaveBeenLastCalledWith(
      'Tray is over the size limit',
      expect.objectContaining({ description })
    )
    notifyOverBinLimits(['Tray', 'Bin'])
    expect(toast.warning).toHaveBeenLastCalledWith(
      '2 bins are over the size limit',
      expect.objectContaining({ description })
    )
  })

  it('says how many shapes got no bin', () => {
    notifyBinTooLarge(1)
    expect(toast.error).toHaveBeenLastCalledWith('Couldn’t put a shape in a bin', {
      description:
        'The bin would be larger than 100 × 100 units. Make the shape smaller, then try again.',
      id: 'bin-too-large'
    })
    notifyBinTooLarge(2)
    expect(toast.error).toHaveBeenLastCalledWith('Couldn’t put 2 shapes in a bin', {
      description:
        'The bin would be larger than 100 × 100 units. Make the shapes smaller or move them farther apart, then try again.',
      id: 'bin-too-large'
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

describe('notifyPatternsUnlocked', () => {
  type Patterns = Array<{ name?: string; pocket?: string }>
  it.each<[string, Patterns, string]>([
    ['one by name', [{ name: 'Row', pocket: 'Socket' }], 'Row was unlocked'],
    ['one by its pocket', [{ pocket: 'Socket' }], 'The pattern of Socket was unlocked'],
    [
      'two patterns of one pocket name',
      [{ pocket: 'Socket' }, { pocket: 'Socket' }],
      '2 patterns of Socket were unlocked'
    ],
    [
      'several with one name',
      [{ name: 'Row', pocket: 'A' }, { name: 'Row', pocket: 'B' }, { pocket: 'Socket' }],
      '2 patterns named Row and the pattern of Socket were unlocked'
    ],
    [
      'several',
      [{ name: 'row' }, { pocket: 'Socket' }],
      'row and the pattern of Socket were unlocked'
    ],
    ['one with no name', [{}], 'A pattern was unlocked'],
    ['how many when any has no name', [{ name: 'Row' }, {}, {}], '3 patterns were unlocked']
  ])('names %s', (_which, patterns, title) => {
    notifyPatternsUnlocked(patterns, true)
    expect(toast.info).toHaveBeenLastCalledWith(
      title,
      expect.objectContaining({ description: expect.stringContaining('Edit > Undo') })
    )
  })

  it('says what the copies are now', () => {
    const description = (): unknown => vi.mocked(toast.info).mock.lastCall?.[1]?.description
    notifyPatternsUnlocked([{ name: 'Row' }], true)
    expect(description()).toBe(
      'The cuts run through it, so the copies are now separate pockets. To get it back, choose Edit > Undo.'
    )
    notifyPatternsUnlocked([{ name: 'Row' }], false)
    expect(description()).toContain('separate pockets and smaller patterns')
  })
})

describe('notifySaveFailed', () => {
  it('says what is wrong, and where a setting is corrected', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const message = 'Base unit must be from 1 to 100,000 mm, not 0.5 mm'
    const field = 'gridfinity.baseUnit'
    notifySaveFailed('invalid', formatValidationErrors([{ field, message, value: 0.5 }]))
    const { description } = vi.mocked(toast.error).mock.lastCall![1]!
    expect(description).toContain('Undo your last change, or correct it in Edit > Preferences')
    expect(description).toContain(message)
  })
})

describe('notifyDefaultsLimited', () => {
  it('gives each setting as it was and as it is', () => {
    notifyDefaultsLimited([{ name: 'Base unit', from: 0.5, to: 1 }])
    expect(toast.info).toHaveBeenLastCalledWith(
      'Your settings for new projects changed',
      expect.objectContaining({
        description: 'Base unit 0.5 mm is now 1 mm. To change it, choose Edit > Preferences.'
      })
    )
  })
})

describe('notifyAutoDepthsKept', () => {
  const parts =
    'keep the depth they had, so they line up, and no longer follow the bin’s height. To set them back, select them and turn on Auto next to Depth.'

  it.each<[Array<string | undefined>, string, string]>([
    [['Socket'], 'Socket is no longer on Auto depth', `Its parts ${parts}`],
    [[undefined], 'A pocket is no longer on Auto depth', `Its parts ${parts}`],
    [['Socket', 'Bit'], '2 pockets are no longer on Auto depth', `Their parts ${parts}`]
  ])('says how many of %j', (names, title, description) => {
    notifyAutoDepthsKept(names)
    expect(toast.info).toHaveBeenLastCalledWith(title, { description, id: 'auto-depths-kept' })
  })
})

describe('notifyNotOnPlates', () => {
  it.each<[Array<string | undefined>, number, string, string]>([
    [['Tray'], 0, 'Tray wasn’t exported', 'Too large for a plate. Split it in Design.'],
    [
      ['Tray', 'Bin 2'],
      2,
      'Tray and Bin 2 weren’t exported',
      'Too large for a plate. Set a smaller margin.'
    ],
    [
      ['Tray', 'Bin 2'],
      1,
      'Tray and Bin 2 weren’t exported',
      'Too large for a plate. Set a smaller margin for some, and split the rest in Design.'
    ],
    [
      ['Tray', undefined],
      0,
      '2 bins weren’t exported',
      'Too large for a plate. Split them in Design.'
    ]
  ])('names %j', (names, fitSmallerMargin, title, description) => {
    const bins = names.map((name) => ({ kind: 'bin' as const, name }))
    notifyNotOnPlates(bins, fitSmallerMargin)
    expect(toast.warning).toHaveBeenCalledWith(title, {
      description,
      id: 'not-on-plates',
      duration: Infinity
    })
  })

  it.each<[Array<'bin' | 'baseplate'>, number, string, string]>([
    [['baseplate'], 0, 'A baseplate wasn’t', 'Make it smaller in Design.'],
    [
      ['bin', 'baseplate'],
      1,
      '2 items weren’t',
      'Set a smaller margin for some, and make the rest smaller in Design.'
    ]
  ])('says how to fit %j, which can’t all be split', (kinds, fitSmaller, who, advice) => {
    notifyNotOnPlates(
      kinds.map((kind) => ({ kind })),
      fitSmaller
    )
    expect(toast.warning).toHaveBeenCalledWith(`${who} exported`, {
      description: `Too large for a plate. ${advice}`,
      id: 'not-on-plates',
      duration: Infinity
    })
  })
})

describe('notifyImported', () => {
  const outline = { pathData: 'M0 0H9V9Z', x: 0, y: 0 }

  const sized = {
    outlines: [outline],
    width: 120.46,
    height: 80,
    holes: 0,
    notches: 0,
    leftOut: {},
    notApplied: {},
    closestEnds: null,
    assumedUnit: null
  }

  it('says how many outlines came in, and how large', () => {
    notifyImported('wrench.svg', { ...sized, holes: 2 })
    expect(toast.success).toHaveBeenCalledWith(
      'Imported wrench.svg',
      expect.objectContaining({
        description: '1 outline, 120.5 × 80 mm. 2 inner outlines became holes.'
      })
    )
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('says how many white shapes were cut into an edge', () => {
    notifyImported('wrench.svg', { ...sized, holes: 1, notches: 1 })
    expect(toast.success).toHaveBeenLastCalledWith(
      'Imported wrench.svg',
      expect.objectContaining({
        description:
          '1 outline, 120.5 × 80 mm. 1 inner outline became a hole. 1 white shape became a notch.'
      })
    )
  })

  it('says what to do when the white background was the part', () => {
    notifyImported('wrench.svg', { ...sized, leftOut: { page: 1 } })
    expect(toast.info).toHaveBeenLastCalledWith(
      'Imported wrench.svg',
      expect.objectContaining({
        description:
          '1 outline, 120.5 × 80 mm. Left out: the white background. If the white background is your part, draw a line around it and import the file again.'
      })
    )
  })

  it('says which unit was used for a file with no size', () => {
    notifyImported('wrench.svg', { ...sized, assumedUnit: 'pt' })
    expect(toast.info).toHaveBeenCalledWith(
      'Imported wrench.svg',
      expect.objectContaining({
        description:
          '1 outline, 120.5 × 80 mm. The file is from Illustrator and has no size, so 1 unit was read as 1 pt (0.35 mm).'
      })
    )
    notifyImported('wrench.svg', { ...sized, assumedUnit: 'px-as-pt' })
    expect(toast.info).toHaveBeenLastCalledWith(
      'Imported wrench.svg',
      expect.objectContaining({
        description:
          '1 outline, 120.5 × 80 mm. The file is from Illustrator, which writes points as px, so 1 px was read as 1 pt (0.35 mm).'
      })
    )
  })

  it('lists what was left out, and stays until it is dismissed', () => {
    notifyImported('wrench.svg', {
      outlines: [outline, outline],
      width: 10,
      height: 10,
      holes: 0,
      notches: 0,
      leftOut: { line: 1, text: 3, image: 2 },
      notApplied: { clip: 2, style: 3 },
      closestEnds: 40,
      assumedUnit: 'px'
    })
    expect(toast.info).toHaveBeenCalledWith('Imported wrench.svg', {
      description:
        '2 outlines, 10 × 10 mm. The file has no size, so 1 unit was read as 1 px (0.26 mm). Left out: text, 2 images, and 1 open line. Not applied: clipping and 3 style rules.',
      id: 'imported',
      duration: Infinity
    })
  })
})

describe('notifySvgNotImported', () => {
  it.each([
    ['too-complex', 'It has too many shapes or points.'],
    ['too-slow', 'It takes too long to read.'],
    ['too-large', 'It is more than 5 m in size.'],
    ['too-far', 'It is more than 100 m from the origin of the page.']
  ] as const)('says why a file is refused: %s', (problem, why) => {
    notifySvgNotImported('map.svg', problem)
    expect(toast.error).toHaveBeenLastCalledWith(
      'Couldn’t import map.svg',
      expect.objectContaining({ description: expect.stringContaining(why) as string })
    )
  })

  it('says what a file with no closed outlines had instead, and what to do', () => {
    notifySvgNotImported('label.svg', 'no-outlines', {
      leftOut: { text: 1, line: 2 },
      closestEnds: 0.31
    })
    expect(toast.error).toHaveBeenLastCalledWith(
      'Couldn’t import label.svg',
      expect.objectContaining({
        description:
          'It has no closed outlines. Left out: text and 2 open lines. The closest line ends are 0.3 mm apart. Up to 0.05 mm is joined. Convert text to paths and close open lines, then import it again.'
      })
    )
  })
})

describe('notifyBaseplateMoveRefused', () => {
  it.each([
    [['Tray'], 'Not moved: Tray would land on another bin'],
    [[undefined], 'Not moved: a bin would land on another bin'],
    [['Tray', undefined, 'Bin 2'], 'Not moved: 3 bins would land on other bins']
  ])('says which bins had no place: %j', (names, title) => {
    notifyBaseplateMoveRefused(names)
    expect(toast.error).toHaveBeenLastCalledWith(
      title,
      expect.objectContaining({
        description: expect.stringContaining('clear Move contents with baseplate') as string
      })
    )
  })
})

describe('notifyNoRoomForBaseplates', () => {
  const said = (): string => JSON.stringify(vi.mocked(toast.error).mock.lastCall)

  it('points to Paste here after a paste only: a duplicate leaves nothing to paste', () => {
    notifyNoRoomForBaseplates('paste')
    expect(said()).toContain('Paste here')
    notifyNoRoomForBaseplates('duplicate')
    expect(said()).toContain('Not duplicated')
    expect(said()).not.toMatch(/paste/i)
  })
})
