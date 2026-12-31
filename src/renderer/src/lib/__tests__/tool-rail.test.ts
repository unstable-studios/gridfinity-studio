import { describe, expect, it } from 'vitest'
import { MORE_COMMANDS, TOOLS } from '../../../../shared/names'
import type { MoreCommandId, ToolId } from '../../../../shared/names'
import { NO_LIBRARY_BIN_TEXT } from '../library-pockets'
import {
  DIVIDER_NEEDS_HOLLOW_BIN,
  DIVIDER_NEEDS_ONE_BIN_HOLLOW,
  DIVIDER_NEEDS_THIS_BIN_HOLLOW,
  NOTHING_SELECTED,
  pickedUnderMore,
  railKind,
  toolAfterChange,
  toolRail
} from '../tool-rail'
import type { Rail, RailFacts, RailKind, RailMoment, RailSelection } from '../tool-rail'

const NONE_CAN_RUN = Object.fromEntries(MORE_COMMANDS.map((id) => [id, false])) as Record<
  MoreCommandId,
  boolean
>

/** Facts for a selection, with nothing else true: no hollow bin, no command that can run. */
function facts(selection: Partial<RailSelection> = {}, more: Partial<RailFacts> = {}): RailFacts {
  return {
    baseplates: false,
    selection: { ...NOTHING_SELECTED, ...selection },
    hasHollowBin: false,
    hasLibraryBin: false,
    canRun: NONE_CAN_RUN,
    reasons: { pattern: 'No pattern yet.', group: 'No group yet.' },
    ...more
  }
}

const can = (...ids: MoreCommandId[]): Record<MoreCommandId, boolean> => ({
  ...NONE_CAN_RUN,
  ...Object.fromEntries(ids.map((id) => [id, true]))
})

/** The rail as a person reads it: each group's buttons, a dimmed one marked with `*`. */
const read = (rail: Rail): string[][] =>
  rail.groups.map((group) => group.map(({ id, dimmed }) => (dimmed ? `${id}*` : id)))
const moreTools = (rail: Rail): string[] | null =>
  rail.more && rail.more.tools.map(({ id, dimmed }) => (dimmed ? `${id}*` : id))
const reasonOf = (rail: Rail, id: string): string | null | undefined =>
  [...rail.groups.flat(), ...(rail.more?.tools ?? [])].find((item) => item.id === id)?.reason

const POCKET_TOOLS = ['rectangle', 'circle', 'polygon']

describe('what the tool rail holds', () => {
  // The table of #897, and the selections it left to the builder.
  it.each<{
    name: string
    given: RailFacts
    rail: string[][]
    more: string[] | null
  }>([
    {
      name: 'nothing, and baseplates not worked on',
      given: facts({}, { hasHollowBin: true }),
      rail: [['select'], ['baseplate', 'bin'], POCKET_TOOLS, ['divider']],
      more: null
    },
    {
      name: 'baseplates worked on, with nothing selected',
      given: facts({}, { baseplates: true, hasHollowBin: true }),
      rail: [['select'], ['baseplate']],
      more: ['bin', ...POCKET_TOOLS, 'divider']
    },
    {
      name: 'baseplates worked on, whatever the selection reads as',
      given: facts({ solidBins: 1, pockets: 2 }, { baseplates: true, hasHollowBin: true }),
      rail: [['select'], ['baseplate']],
      more: ['bin', ...POCKET_TOOLS, 'divider']
    },
    {
      name: 'a bin',
      given: facts({ solidBins: 1 }, { hasLibraryBin: true }),
      rail: [['select'], [...POCKET_TOOLS, 'addPocketFromLibrary'], ['divider*']],
      more: ['baseplate', 'bin']
    },
    {
      name: 'a hollow bin',
      given: facts({ hollowBins: 1 }, { hasHollowBin: true }),
      rail: [['select'], ['divider']],
      more: ['baseplate', 'bin', ...POCKET_TOOLS]
    },
    {
      name: 'a pocket in a bin',
      given: facts({ pockets: 1 }, { hasLibraryBin: true, canRun: can('pattern') }),
      rail: [['select'], [...POCKET_TOOLS, 'addPocketFromLibrary'], ['pattern', 'group*']],
      more: ['baseplate', 'bin', 'divider*']
    },
    {
      name: 'several pockets',
      given: facts({ pockets: 3 }, { hasLibraryBin: true, canRun: can('group') }),
      rail: [['select'], [...POCKET_TOOLS, 'addPocketFromLibrary'], ['pattern*', 'group']],
      more: ['baseplate', 'bin', 'divider*']
    },
    {
      name: 'several bins, one of them solid',
      given: facts({ solidBins: 1, hollowBins: 1 }, { hasHollowBin: true }),
      rail: [['select'], [...POCKET_TOOLS, 'addPocketFromLibrary*'], ['divider']],
      more: ['baseplate', 'bin']
    },
    {
      name: 'several hollow bins',
      given: facts({ hollowBins: 2 }, { hasHollowBin: true }),
      rail: [['select'], ['divider']],
      more: ['baseplate', 'bin', ...POCKET_TOOLS]
    },
    {
      name: 'a divider',
      given: facts({ dividers: 1 }, { hasHollowBin: true }),
      rail: [['select'], ['divider']],
      more: ['baseplate', 'bin', ...POCKET_TOOLS]
    },
    {
      name: 'a bin and a pocket',
      given: facts({ solidBins: 1, pockets: 1 }, { hasHollowBin: true }),
      rail: [['select']],
      more: ['baseplate', 'bin', ...POCKET_TOOLS, 'divider']
    },
    {
      name: 'a pocket and a divider',
      given: facts({ pockets: 1, dividers: 1 }),
      rail: [['select']],
      more: ['baseplate', 'bin', ...POCKET_TOOLS, 'divider*']
    }
  ])('for $name', ({ given, rail, more }) => {
    const held = toolRail(given)
    expect(read(held)).toEqual(rail)
    expect(moreTools(held)).toEqual(more)
  })

  it('starts with Select, alone in its group, whatever is selected', () => {
    for (const selection of [
      {},
      { solidBins: 1 },
      { hollowBins: 2 },
      { pockets: 1 },
      { dividers: 1 }
    ])
      for (const baseplates of [false, true]) {
        expect(read(toolRail(facts(selection, { baseplates })))[0]).toEqual(['select'])
      }
  })

  it('offers every tool once: on the rail, or else under More in the order of the tools', () => {
    const all = TOOLS.map(({ id }) => id)
    const selections: Partial<RailSelection>[] = [
      {},
      { solidBins: 1 },
      { hollowBins: 1 },
      { pockets: 1 },
      { dividers: 1 },
      { solidBins: 1, dividers: 1 }
    ]
    for (const selection of selections)
      for (const baseplates of [false, true]) {
        const rail = toolRail(facts(selection, { baseplates }))
        const onRail = rail.groups.flat().map(({ id }) => id)
        const under = rail.more?.tools.map(({ id }) => id) ?? []
        expect([...onRail, ...under].filter((id) => all.includes(id as never)).sort()).toEqual(
          [...all].sort()
        )
        expect(under).toEqual(all.filter((id) => under.includes(id)))
      }
  })

  it('has no More only when the rail holds every tool', () => {
    expect(toolRail(facts()).more).toBeNull()
    // Even with a command that can run: Auto-arrange is in the Arrange menu.
    expect(toolRail(facts({}, { canRun: can('autoArrange') })).more).toBeNull()
    expect(toolRail(facts({ solidBins: 1 })).more).not.toBeNull()
  })
})

describe('the commands under More', () => {
  it('are the ones that can run, in the order of the menus', () => {
    const { more } = toolRail(
      facts(
        { solidBins: 2 },
        { canRun: can('autoArrange', 'joinBins', 'group', 'arrangePocketRows') }
      )
    )
    expect(more?.commands).toEqual(['group', 'arrangePocketRows', 'joinBins', 'autoArrange'])
  })

  it('are none when none can run', () => {
    expect(toolRail(facts({ solidBins: 1 })).more?.commands).toEqual([])
  })

  it('leave out the ones that are a button on the rail', () => {
    // A pocket's rail has Pattern and Group, so More lists neither, able to run or not.
    const everything = can(...MORE_COMMANDS)
    const pocket = toolRail(facts({ pockets: 2 }, { canRun: everything }))
    expect(pocket.more?.commands).toEqual(
      MORE_COMMANDS.filter((id) => id !== 'pattern' && id !== 'group')
    )
    // A bin's rail has neither, so More lists both.
    expect(toolRail(facts({ solidBins: 1 }, { canRun: everything })).more?.commands).toEqual(
      MORE_COMMANDS
    )
  })
})

describe('a dimmed button of the rail', () => {
  it('is Divider until a selected bin is hollow, whatever else the layout has', () => {
    // Another bin of the layout is hollow, and the selected one is not.
    const solid = toolRail(facts({ solidBins: 1 }, { hasHollowBin: true }))
    expect(read(solid).flat()).toContain('divider*')
    expect(reasonOf(solid, 'divider')).toBe(DIVIDER_NEEDS_THIS_BIN_HOLLOW)

    const several = toolRail(facts({ solidBins: 2 }, { hasHollowBin: true }))
    expect(reasonOf(several, 'divider')).toBe(DIVIDER_NEEDS_ONE_BIN_HOLLOW)

    const hollow = toolRail(facts({ hollowBins: 1 }, { hasHollowBin: true }))
    expect(read(hollow).flat()).toContain('divider')
    expect(reasonOf(hollow, 'divider')).toBeNull()

    const oneOfTwo = toolRail(facts({ solidBins: 1, hollowBins: 1 }, { hasHollowBin: true }))
    expect(reasonOf(oneOfTwo, 'divider')).toBeNull()
  })

  it('is Divider with nothing selected until the layout has a hollow bin', () => {
    const without = toolRail(facts())
    expect(read(without).flat()).toContain('divider*')
    expect(reasonOf(without, 'divider')).toBe(DIVIDER_NEEDS_HOLLOW_BIN)
    const withOne = toolRail(facts({}, { hasHollowBin: true }))
    expect(reasonOf(withOne, 'divider')).toBeNull()
  })

  it('is Divider under More by the same rule as on the rail', () => {
    const without = toolRail(facts({ pockets: 1 }))
    expect(moreTools(without)).toContain('divider*')
    expect(reasonOf(without, 'divider')).toBe(DIVIDER_NEEDS_HOLLOW_BIN)
    expect(moreTools(toolRail(facts({ pockets: 1 }, { hasHollowBin: true })))).toContain('divider')
  })

  it('is never Divider for a selected divider, which is in a hollow bin', () => {
    expect(reasonOf(toolRail(facts({ dividers: 1 })), 'divider')).toBeNull()
  })

  it('is Library for a pocket in no bin, with what to do', () => {
    const loose = toolRail(facts({ pockets: 1 }))
    expect(read(loose)[1]).toEqual([...POCKET_TOOLS, 'addPocketFromLibrary*'])
    expect(reasonOf(loose, 'addPocketFromLibrary')).toBe(NO_LIBRARY_BIN_TEXT)
    expect(NO_LIBRARY_BIN_TEXT).toBe('Select a bin.')
    const inBin = toolRail(facts({ pockets: 1 }, { hasLibraryBin: true }))
    expect(reasonOf(inBin, 'addPocketFromLibrary')).toBeNull()
  })

  it('is Group until it can run, and Pattern likewise, each with the reason its menu item gives', () => {
    const one = toolRail(
      facts(
        { pockets: 1 },
        { canRun: can('pattern'), reasons: { pattern: null, group: 'Select two or more.' } }
      )
    )
    expect(read(one)[2]).toEqual(['pattern', 'group*'])
    expect(reasonOf(one, 'group')).toBe('Select two or more.')
    expect(reasonOf(one, 'pattern')).toBeNull()

    const two = toolRail(
      facts(
        { pockets: 2 },
        { canRun: can('group'), reasons: { pattern: 'Select one pocket.', group: null } }
      )
    )
    expect(read(two)[2]).toEqual(['pattern*', 'group'])
    expect(reasonOf(two, 'pattern')).toBe('Select one pocket.')
    expect(reasonOf(two, 'group')).toBeNull()
  })

  it('never dims Select, Baseplate, Bin or a pocket tool', () => {
    for (const selection of [{}, { solidBins: 1 }, { pockets: 1 }, { solidBins: 1, pockets: 1 }])
      for (const baseplates of [false, true]) {
        const rail = toolRail(facts(selection, { baseplates }))
        const dimmed = [...rail.groups.flat(), ...(rail.more?.tools ?? [])]
          .filter(({ dimmed }) => dimmed)
          .map(({ id }) => id)
        expect(
          dimmed.filter(
            (id) => !['divider', 'addPocketFromLibrary', 'pattern', 'group'].includes(id)
          )
        ).toEqual([])
      }
  })

  it('gives a reason whenever it is dimmed, and none when it is not', () => {
    const rail = toolRail(facts({ pockets: 1 }))
    for (const { id, dimmed, reason } of [...rail.groups.flat(), ...(rail.more?.tools ?? [])]) {
      expect(reason !== null, id).toBe(dimmed)
    }
  })
})

describe('which rail a selection gets', () => {
  it.each<{ name: string; selection: Partial<RailSelection>; baseplates?: true; kind: RailKind }>([
    { name: 'nothing', selection: {}, kind: 'nothing' },
    {
      name: 'nothing while baseplates are worked on',
      selection: {},
      baseplates: true,
      kind: 'baseplates'
    },
    {
      name: 'a bin while baseplates are worked on',
      selection: { solidBins: 1 },
      baseplates: true,
      kind: 'baseplates'
    },
    { name: 'a bin', selection: { solidBins: 1 }, kind: 'bins' },
    { name: 'a hollow bin', selection: { hollowBins: 1 }, kind: 'hollowBins' },
    {
      name: 'a solid bin and a hollow one',
      selection: { solidBins: 1, hollowBins: 1 },
      kind: 'bins'
    },
    { name: 'pockets', selection: { pockets: 4 }, kind: 'pockets' },
    { name: 'a divider', selection: { dividers: 1 }, kind: 'dividers' },
    { name: 'a bin and a pocket', selection: { hollowBins: 1, pockets: 1 }, kind: 'mixed' },
    { name: 'a pocket and a divider', selection: { pockets: 1, dividers: 1 }, kind: 'mixed' },
    { name: 'a bin and a divider', selection: { solidBins: 1, dividers: 1 }, kind: 'mixed' }
  ])('for $name', ({ selection, baseplates = false, kind }) => {
    expect(railKind(facts(selection, { baseplates }))).toBe(kind)
  })
})

describe('the tool after a change', () => {
  const HOLLOW = { hasHollowBin: true }
  /** A moment: the rail for these facts, with these ids selected. */
  const at = (given: RailFacts, ...selectedIds: string[]): RailMoment => ({
    rail: toolRail(given),
    selectedIds
  })
  const NOTHING = at(facts())
  const NOTHING_AND_A_HOLLOW_BIN = at(facts({}, HOLLOW))
  const SOLID_BIN = at(facts({ solidBins: 1 }), 'a')
  const HOLLOW_BIN = at(facts({ hollowBins: 1 }, HOLLOW), 'a')
  const BASEPLATES = at(facts({}, { baseplates: true }))

  it.each<{ name: string; picked: ToolId; before: RailMoment; now: RailMoment; tool: ToolId }>([
    // ── The selection changes ────────────────────────────────────────────────
    {
      name: 'Bin, then a bin is selected: the rail no longer holds it',
      picked: 'bin',
      before: NOTHING,
      now: SOLID_BIN,
      tool: 'select'
    },
    {
      name: 'Divider, then a solid bin is selected while another is hollow: dimmed there',
      picked: 'divider',
      before: NOTHING_AND_A_HOLLOW_BIN,
      now: at(facts({ solidBins: 1 }, HOLLOW), 'a'),
      tool: 'select'
    },
    {
      name: 'Divider, then a hollow bin is selected',
      picked: 'divider',
      before: NOTHING_AND_A_HOLLOW_BIN,
      now: HOLLOW_BIN,
      tool: 'divider'
    },
    {
      name: 'Divider, then a divider is selected',
      picked: 'divider',
      before: HOLLOW_BIN,
      now: at(facts({ dividers: 1 }, HOLLOW), 'd'),
      tool: 'divider'
    },
    {
      name: 'Rectangle, then a bin is selected',
      picked: 'rectangle',
      before: NOTHING,
      now: SOLID_BIN,
      tool: 'rectangle'
    },
    {
      name: 'Rectangle, then a pocket is selected',
      picked: 'rectangle',
      before: SOLID_BIN,
      now: at(facts({ pockets: 1 }), 'p'),
      tool: 'rectangle'
    },
    {
      name: 'Rectangle, then a hollow bin is selected: under More there',
      picked: 'rectangle',
      before: NOTHING_AND_A_HOLLOW_BIN,
      now: HOLLOW_BIN,
      tool: 'select'
    },
    {
      name: 'Rectangle, then a pocket and its bin are selected',
      picked: 'rectangle',
      before: SOLID_BIN,
      now: at(facts({ solidBins: 1, pockets: 1 }), 'a', 'p'),
      tool: 'select'
    },
    {
      name: 'Bin from More, then nothing is selected: on the rail there',
      picked: 'bin',
      before: SOLID_BIN,
      now: NOTHING,
      tool: 'bin'
    },
    {
      name: 'Bin from More, then another bin is selected, with the same rail',
      picked: 'bin',
      before: SOLID_BIN,
      now: at(facts({ solidBins: 1 }), 'b'),
      tool: 'select'
    },
    {
      name: 'Rectangle, then another bin is selected, with the same rail',
      picked: 'rectangle',
      before: SOLID_BIN,
      now: at(facts({ solidBins: 1 }), 'b'),
      tool: 'rectangle'
    },
    {
      name: 'Select, whatever is selected',
      picked: 'select',
      before: NOTHING,
      now: at(facts({ solidBins: 1, pockets: 1, dividers: 1 }), 'a', 'p', 'd'),
      tool: 'select'
    },
    // ── The rail changes with the selection as it was ────────────────────────
    {
      name: 'Rectangle, then the selected bin is made hollow: under More there',
      picked: 'rectangle',
      before: SOLID_BIN,
      now: HOLLOW_BIN,
      tool: 'select'
    },
    {
      name: 'Divider, then the selected bin is made solid: dimmed there',
      picked: 'divider',
      before: HOLLOW_BIN,
      now: SOLID_BIN,
      tool: 'select'
    },
    {
      name: 'Divider with nothing selected, then the one hollow bin is solid again: dimmed there',
      picked: 'divider',
      before: NOTHING_AND_A_HOLLOW_BIN,
      now: NOTHING,
      tool: 'select'
    },
    {
      name: 'Bin, then a bin is made hollow with nothing selected: still on the rail',
      picked: 'bin',
      before: NOTHING,
      now: NOTHING_AND_A_HOLLOW_BIN,
      tool: 'bin'
    },
    {
      name: 'Bin, then baseplates are worked on: under More there',
      picked: 'bin',
      before: NOTHING,
      now: BASEPLATES,
      tool: 'select'
    },
    {
      name: 'Bin, then baseplates are worked on with a bin hollow: other buttons, none dimmed',
      picked: 'bin',
      before: NOTHING_AND_A_HOLLOW_BIN,
      now: BASEPLATES,
      tool: 'select'
    },
    {
      name: 'Baseplate, then baseplates are worked on',
      picked: 'baseplate',
      before: NOTHING,
      now: BASEPLATES,
      tool: 'baseplate'
    },
    {
      name: 'Bin from More while baseplates are worked on, then they are not',
      picked: 'bin',
      before: BASEPLATES,
      now: NOTHING,
      tool: 'bin'
    },
    // ── Neither changes: a tool was picked, or something else happened ───────
    {
      name: 'Bin from More with a bin selected, and nothing else',
      picked: 'bin',
      before: SOLID_BIN,
      now: SOLID_BIN,
      tool: 'bin'
    },
    {
      name: 'Bin from More with a bin selected, then More lists another command',
      picked: 'bin',
      before: SOLID_BIN,
      now: at(facts({ solidBins: 1 }, { canRun: can('arrangePocketRows', 'autoArrange') }), 'a'),
      tool: 'bin'
    },
    {
      name: 'Rectangle from More with a hollow bin selected, and nothing else',
      picked: 'rectangle',
      before: HOLLOW_BIN,
      now: HOLLOW_BIN,
      tool: 'rectangle'
    }
  ])('$name', ({ picked, before, now, tool }) => {
    expect(toolAfterChange(picked, before, now)).toBe(tool)
  })

  it('gives the picked tool or Select, and the same again when asked twice', () => {
    const moments = [
      NOTHING,
      NOTHING_AND_A_HOLLOW_BIN,
      SOLID_BIN,
      HOLLOW_BIN,
      BASEPLATES,
      at(facts({ pockets: 3 }), 'p', 'q', 'r'),
      at(facts({ dividers: 1 }, HOLLOW), 'd'),
      at(facts({ solidBins: 1, dividers: 1 }, HOLLOW), 'a', 'd')
    ]
    for (const before of moments) {
      for (const now of moments) {
        for (const { id } of TOOLS) {
          const tool = toolAfterChange(id, before, now)
          expect(tool === id || tool === 'select').toBe(true)
          expect(toolAfterChange(tool, before, now)).toBe(tool)
          expect(toolAfterChange(tool, now, now)).toBe(tool)
        }
      }
    }
  })
})

describe('whether More stands for the picked tool', () => {
  it.each<{ name: string; picked: ToolId; given: RailFacts; under: boolean }>([
    { name: 'Bin with a bin selected', picked: 'bin', given: facts({ solidBins: 1 }), under: true },
    {
      name: 'Rectangle with a bin selected: on the rail',
      picked: 'rectangle',
      given: facts({ solidBins: 1 }),
      under: false
    },
    {
      name: 'Select with a bin selected',
      picked: 'select',
      given: facts({ solidBins: 1 }),
      under: false
    },
    {
      name: 'Bin while baseplates are worked on',
      picked: 'bin',
      given: facts({}, { baseplates: true }),
      under: true
    },
    { name: 'Bin with nothing selected: no More', picked: 'bin', given: facts(), under: false }
  ])('$name', ({ picked, given, under }) => {
    expect(pickedUnderMore(picked, toolRail(given))).toBe(under)
  })

  it('holds for every tool that is not a button of the rail, and for no other', () => {
    for (const selection of [{}, { solidBins: 1 }, { hollowBins: 1 }, { pockets: 1 }]) {
      const rail = toolRail(facts(selection))
      const onRail = rail.groups.flat().map(({ id }) => id)
      for (const { id } of TOOLS) {
        expect(pickedUnderMore(id, rail)).toBe(!onRail.includes(id))
      }
    }
  })
})
