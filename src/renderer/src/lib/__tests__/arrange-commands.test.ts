import { describe, expect, it } from 'vitest'
import {
  COPIES_DONT_FIT_TEXT,
  POCKETS_DONT_FIT_TEXT,
  TOGETHER_DONT_FIT_TEXT,
  arrangeCommands,
  canRun,
  commandForKey
} from '../arrange-commands'
import type { ArrangeTarget } from '@/layout-engine/arrange-target'
import { COMMANDS, COMMAND_NAMES } from '../../../../shared/names'
import type { BinTarget, Command, CommandId } from '../../../../shared/names'

const box = (id: string, minX: number, w: number): ArrangeTarget['boxes'][number] => ({
  id,
  minX,
  minY: 0,
  maxX: minX + w,
  maxY: 10,
  shapeIds: [id],
  isGroup: false
})
const frame = { minX: 0, minY: 0, maxX: 100, maxY: 15 }

const byId = (
  target: ArrangeTarget | null
): Record<string, ReturnType<typeof arrangeCommands>[0]> =>
  Object.fromEntries(arrangeCommands(target).map((c) => [c.id, c]))

/** What the window calls the command `id` where it works on `target`. */
const nameFor = (id: CommandId, target: BinTarget): string => {
  const command: Command = COMMANDS.find((one) => one.id === id)!
  return command.targetNames![target]!
}

describe('arrangeCommands', () => {
  it('lists every command, none of them runnable, with nothing to arrange', () => {
    const commands = arrangeCommands(null)
    expect(commands).toHaveLength(8)
    expect(commands.some(canRun)).toBe(false)
  })

  it('names every command from the list of names, where both menus offer it', () => {
    const named: readonly Command[] = COMMANDS
    for (const { id, label } of arrangeCommands(null)) {
      const entry = named.find((command) => command.id === id)
      expect(entry?.name, id).toBe(label)
      expect(entry?.menus, id).toEqual(['arrange', 'context'])
    }
  })

  it('offers aligning and, from three shapes, distributing a selection', () => {
    const two: ArrangeTarget = {
      kind: 'shapes',
      patterned: false,
      boxes: [box('a', 0, 10), box('b', 20, 10)],
      modes: ['left', 'centerX', 'right', 'top', 'centerY', 'bottom'],
      canDistribute: false
    }
    const commands = byId(two)
    expect(canRun(commands['align-left'])).toBe(true)
    expect(commands['align-left'].label).toBe(COMMAND_NAMES['align-left'])
    expect(canRun(commands['distribute-horizontal'])).toBe(false)
    expect(canRun(byId({ ...two, canDistribute: true })['distribute-horizontal'])).toBe(true)
  })

  it('offers only centering for one pocket, named for its bin', () => {
    const commands = byId({
      kind: 'shapeInBin',
      patterned: false,
      boxes: [box('a', 0, 10)],
      frame,
      modes: ['centerX', 'centerY'],
      canDistribute: false
    })
    expect(commands['align-left'].offered).toBe(false)
    expect(commands['align-centerX'].label).toBe(nameFor('align-centerX', 'shapeInBin'))
    expect(canRun(commands['align-centerY'])).toBe(true)
  })

  it('distributes a bin’s pockets only along a way they fit', () => {
    const commands = byId({
      kind: 'binPockets',
      patterned: false,
      boxes: [box('a', 0, 40), box('b', 50, 40)],
      frame,
      modes: ['centerX', 'centerY'],
      canDistribute: true
    })
    expect(commands['align-centerX'].label).toBe(nameFor('align-centerX', 'binPockets'))
    expect(commands['distribute-horizontal'].label).toBe(
      nameFor('distribute-horizontal', 'binPockets')
    )
    expect(canRun(commands['distribute-horizontal'])).toBe(true)
    // Two 10-high pockets one above the other need 20 in a 15-deep bin.
    expect(commands['distribute-vertical'].offered).toBe(true)
    expect(canRun(commands['distribute-vertical'])).toBe(false)
    expect(commands['distribute-vertical'].disabledReason).toBe(
      'One above another, the pockets don’t fit in the bin. Make the bin deeper, or its pockets, patterns or groups smaller along Y.'
    )
  })
})

describe('why a command is dimmed, by what was measured', () => {
  const inBin: Pick<ArrangeTarget, 'frame' | 'modes' | 'canDistribute'> = {
    frame,
    modes: ['centerX', 'centerY'],
    canDistribute: false
  }
  const why = (target: ArrangeTarget, id: string): string | undefined =>
    byId(target)[id].disabledReason
  /** A box as `box` makes it, `h` high from `minY`. */
  const tall = (id: string, minY: number, h: number): ArrangeTarget['boxes'][number] => ({
    ...box(id, 0, 10),
    minY,
    maxY: minY + h
  })

  it.each(['shapeInBin', 'binPockets'] as const)(
    'names the copies for one patterned pocket: %s',
    (kind) => {
      const wide: ArrangeTarget = { ...inBin, kind, patterned: true, boxes: [box('a', 0, 110)] }
      expect(why(wide, 'align-centerX')).toBe(COPIES_DONT_FIT_TEXT.centerX)
      expect(why(wide, 'align-centerY')).toBeUndefined()
      const deep: ArrangeTarget = { ...wide, boxes: [tall('a', 0, 20)] }
      expect(why(deep, 'align-centerX')).toBeUndefined()
      expect(why(deep, 'align-centerY')).toBe(COPIES_DONT_FIT_TEXT.centerY)
      // With no copies it can always be centered, however big.
      expect(why({ ...wide, patterned: false }, 'align-centerX')).toBeUndefined()
    }
  )

  it('names the pockets together for a bin’s pockets, where the box around them all was measured', () => {
    // Each is 40 wide and fits the 100 on its own. From 0 to 110 they don't.
    const apart: ArrangeTarget = {
      ...inBin,
      kind: 'binPockets',
      patterned: true,
      boxes: [box('a', 0, 40), box('b', 70, 40)]
    }
    expect(why(apart, 'align-centerX')).toBe(TOGETHER_DONT_FIT_TEXT.centerX)
    expect(why(apart, 'align-centerY')).toBeUndefined()
    const above: ArrangeTarget = { ...apart, boxes: [tall('a', 0, 10), tall('b', 10, 10)] }
    expect(why(above, 'align-centerX')).toBeUndefined()
    expect(why(above, 'align-centerY')).toBe(TOGETHER_DONT_FIT_TEXT.centerY)
    // One of them too wide on its own, which only a patterned one can be held to: the same
    // text, which names the patterns as well as the room between the pockets.
    const one: ArrangeTarget = { ...apart, boxes: [box('a', 0, 110), box('b', 0, 10)] }
    expect(why(one, 'align-centerX')).toBe(TOGETHER_DONT_FIT_TEXT.centerX)
    expect(TOGETHER_DONT_FIT_TEXT.centerX).toContain(
      'pockets and patterns smaller or closer together'
    )
    // Closer together they fit, with the pattern as it was.
    const closer: ArrangeTarget = { ...apart, boxes: [box('a', 0, 40), box('b', 50, 40)] }
    expect(why(closer, 'align-centerX')).toBeUndefined()
    expect(why({ ...apart, patterned: false }, 'align-centerX')).toBeUndefined()
  })

  it('gives one reason for what doesn’t fit side by side, be it pockets, a pattern or a group', () => {
    const boxes = [box('a', 0, 60), box('b', 60, 60)]
    const pockets: ArrangeTarget = {
      ...inBin,
      kind: 'binPockets',
      patterned: false,
      boxes,
      canDistribute: true
    }
    const withPattern: ArrangeTarget = { ...pockets, patterned: true }
    const withGroup: ArrangeTarget = {
      ...pockets,
      boxes: [{ ...boxes[0], isGroup: true, shapeIds: ['a', 'c'] }, boxes[1]]
    }
    for (const target of [pockets, withPattern, withGroup]) {
      expect(why(target, 'distribute-horizontal')).toBe(POCKETS_DONT_FIT_TEXT.horizontal)
      expect(why(target, 'distribute-vertical')).toBe(POCKETS_DONT_FIT_TEXT.vertical)
    }
    // It says nothing of a pocket's width or height, which a pattern and a group don't have.
    for (const text of Object.values(POCKETS_DONT_FIT_TEXT)) {
      expect(text).not.toMatch(/pockets’ (width|height)/)
      expect(text).toMatch(/pockets, patterns or groups smaller along [XY]\.$/)
    }
  })
})

describe('commandForKey', () => {
  const commands = arrangeCommands(null)
  const press = (
    key: string,
    code: string,
    mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}
  ): string | undefined =>
    commandForKey(commands, {
      key,
      code,
      metaKey: false,
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      ...mods
    })?.id

  it('takes the command key, Shift and the command’s key', () => {
    expect(press('ArrowLeft', 'ArrowLeft')).toBe('align-left')
    expect(press('H', 'KeyH')).toBe('align-centerX')
    expect(press('h', 'KeyH', { ctrlKey: false, metaKey: true })).toBe('align-centerX')
  })

  it('needs both modifiers and no Alt', () => {
    expect(press('H', 'KeyH', { shiftKey: false })).toBeUndefined()
    expect(press('H', 'KeyH', { ctrlKey: false })).toBeUndefined()
    expect(press('H', 'KeyH', { altKey: true })).toBeUndefined()
  })

  it('follows the letter the layout types, not where the key is', () => {
    // On AZERTY the key that types D is where QWERTY has it, but A and Q swap.
    expect(press('D', 'KeyD')).toBe('distribute-horizontal')
    expect(press('V', 'KeyV')).toBe('align-centerY')
    expect(press('A', 'KeyQ')).toBeUndefined()
    expect(press('E', 'KeyQ')).toBe('distribute-vertical')
  })

  it('uses the key’s place on a layout without Latin letters', () => {
    // Russian: the key in the place of H types Р.
    expect(press('Р', 'KeyH')).toBe('align-centerX')
  })

  it('leaves punctuation on a letter key alone', () => {
    // Dvorak: the key in the place of E types > with Shift.
    expect(press('>', 'KeyE')).toBeUndefined()
  })
})
