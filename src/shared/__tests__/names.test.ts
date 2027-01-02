import { describe, expect, it } from 'vitest'
import {
  COMMANDS,
  LEFT_TABS,
  MENUS,
  MODES,
  MORE_COMMANDS,
  PANELS,
  PRINT_VIEWS,
  RAIL_NAMES,
  SECTIONS,
  TOOLS
} from '../names'
import type { Command } from '../names'

const commands: readonly Command[] = COMMANDS
const sections: ReadonlyArray<{
  id: string
  name: string
  panels: readonly ('left' | 'properties')[]
  counted?: true
  fieldGroup?: true
}> = SECTIONS
const menuIds: readonly string[] = MENUS.map(({ id }) => id)

/** The values that are in `values` more than once. */
const repeated = (values: readonly string[]): string[] =>
  values.filter((value, at) => values.indexOf(value) !== at)

/** Every name `command` can show: its own, and the ones it has where it works on a bin. */
const namesOf = (command: Command): string[] => [
  command.name,
  ...Object.values(command.targetNames ?? {})
]

const lists: Record<string, ReadonlyArray<{ id: string; name: string }>> = {
  TOOLS,
  MODES,
  PRINT_VIEWS,
  PANELS,
  LEFT_TABS,
  SECTIONS,
  MENUS,
  COMMANDS
}

/**
 * Every id and name of the module, written out a second time. The components, the other tests
 * and the end-to-end specs all read the module, so none of them notices a slip of the keyboard
 * in it: this table does. Renaming something is therefore a change to two files, the module and
 * this table, and to nothing else.
 */
const WRITTEN_OUT: Record<string, Array<[id: string, name: string]>> = {
  TOOLS: [
    ['select', 'Select'],
    ['baseplate', 'Baseplate'],
    ['bin', 'Bin'],
    ['rectangle', 'Rectangle'],
    ['circle', 'Ellipse'],
    ['polygon', 'Polygon'],
    ['divider', 'Divider']
  ],
  MODES: [
    ['layout', 'Design'],
    ['review', 'Print']
  ],
  PRINT_VIEWS: [
    ['layout', 'Layout'],
    ['plates', 'Plates']
  ],
  PANELS: [
    ['tools', 'Tools'],
    ['properties', 'Properties'],
    ['history', 'History']
  ],
  LEFT_TABS: [
    ['outline', 'Outline'],
    ['library', 'Library']
  ],
  SECTIONS: [
    ['space', 'Space'],
    ['baseplates', 'Baseplates'],
    ['bins', 'Bins'],
    ['notInBin', 'Not in a bin'],
    ['printer', 'Printer'],
    ['plates', 'Plates'],
    ['shapes', 'Shapes'],
    ['binProperties', 'Bin properties'],
    ['shapeProperties', 'Shape properties'],
    ['dividerProperties', 'Divider properties'],
    ['patternProperties', 'Pattern properties'],
    ['groupProperties', 'Group properties'],
    ['baseplateProperties', 'Baseplate properties'],
    ['padding', 'Padding'],
    ['features', 'Features'],
    ['inTheDrawer', 'In the space'],
    ['drawerProperties', 'Space properties'],
    ['fill', 'Fill'],
    ['join', 'Join']
  ],
  MENUS: [
    ['file', 'File'],
    ['edit', 'Edit'],
    ['arrange', 'Arrange'],
    ['help', 'Help']
  ],
  COMMANDS: [
    ['newProject', 'New project'],
    ['newFromExample', 'New from example'],
    ['openProject', 'Open project…'],
    ['openRecent', 'Open recent'],
    ['noRecentProjects', 'No recent projects'],
    ['save', 'Save'],
    ['saveAs', 'Save as…'],
    ['importSvg', 'Import SVG…'],
    ['export', 'Export'],
    ['exportStl', 'STL…'],
    ['export3mf', '3MF…'],
    ['undo', 'Undo'],
    ['redo', 'Redo'],
    ['showHistory', 'Show history'],
    ['hideHistory', 'Hide history'],
    ['hideOutline', 'Hide outline'],
    ['showOutline', 'Show outline'],
    ['cut', 'Cut'],
    ['copy', 'Copy'],
    ['paste', 'Paste'],
    ['selectAll', 'Select all'],
    ['pattern', 'Pattern…'],
    ['unlockPattern', 'Unlock pattern'],
    ['group', 'Group'],
    ['ungroup', 'Ungroup'],
    ['preferences', 'Preferences…'],
    ['align-left', 'Align left'],
    ['align-centerX', 'Align horizontal centers'],
    ['align-right', 'Align right'],
    ['align-top', 'Align top'],
    ['align-centerY', 'Align vertical centers'],
    ['align-bottom', 'Align bottom'],
    ['distribute-horizontal', 'Distribute horizontally'],
    ['distribute-vertical', 'Distribute vertically'],
    ['arrangePocketRows', 'Arrange pockets in rows'],
    ['joinBins', 'Join bins'],
    ['autoArrange', 'Auto-arrange bins…'],
    ['userGuide', 'User guide'],
    ['sourceCode', 'Source code'],
    ['reportBug', 'Report a bug'],
    ['about', 'About Gridfinity Studio'],
    ['addBinHere', 'Add bin here'],
    ['pasteHere', 'Paste here'],
    ['rename', 'Rename'],
    ['stackingLip', 'Stacking lip'],
    ['addBinBeside', 'Add bin beside'],
    ['addPocketFromLibrary', 'Add pocket from library…'],
    ['size', 'Size'],
    ['addColumn', 'Add a column'],
    ['removeColumn', 'Remove a column'],
    ['addRow', 'Add a row'],
    ['removeRow', 'Remove a row'],
    ['taller', 'Taller'],
    ['shorter', 'Shorter'],
    ['exportThisBin', 'Export this bin…'],
    ['depth', 'Depth'],
    ['fullDepth', 'Full depth'],
    ['threeQuarterDepth', 'Three quarters'],
    ['halfDepth', 'Half'],
    ['quarterDepth', 'One quarter'],
    ['moveToBin', 'Move to bin'],
    ['takeOutOfBin', 'Take out of bin'],
    ['putInBin', 'Put in a bin'],
    ['duplicate', 'Duplicate'],
    ['resetView', 'Reset view'],
    ['delete', 'Delete'],
    ['addDrawer', 'Set size'],
    ['add', 'Add'],
    ['addBaseplate', 'Add baseplate'],
    ['addBin', 'Add bin'],
    ['arrangeInRows', 'Arrange in rows'],
    ['deleteSelected', 'Delete selected'],
    ['exportAs3mf', 'Export 3MF…'],
    ['exportAsStl', 'Export STL…'],
    ['more', 'More']
  ]
}

/** What the commands that are a button on the tool rail are called there, written out again. */
const RAIL_NAMES_WRITTEN_OUT: Record<string, string> = {
  pattern: 'Pattern',
  group: 'Group',
  addPocketFromLibrary: 'Library'
}

/** The commands More on the tool rail can list, in the order it lists them, written out again. */
const MORE_WRITTEN_OUT = [
  'pattern',
  'unlockPattern',
  'group',
  'ungroup',
  'arrangePocketRows',
  'joinBins',
  'autoArrange'
]

/** The places a command can be offered that are not a menu of the menu bar. */
const OTHER_PLACES = ['context', 'more']

/** The names the commands have where they work on a bin, written out a second time as well. */
const TARGET_NAMES_WRITTEN_OUT: Record<string, Record<string, string>> = {
  'align-centerX': {
    shapeInBin: 'Center horizontally in bin',
    binPockets: 'Center pockets horizontally'
  },
  'align-centerY': {
    shapeInBin: 'Center vertically in bin',
    binPockets: 'Center pockets vertically'
  },
  'distribute-horizontal': { binPockets: 'Distribute pockets horizontally' },
  'distribute-vertical': { binPockets: 'Distribute pockets vertically' }
}

/** The commands that are a button and in no menu. Any other command with no menu is a slip. */
const BUTTONS_ONLY = [
  'addDrawer',
  'add',
  'addBaseplate',
  'addBin',
  'arrangeInRows',
  'deleteSelected',
  'exportAs3mf',
  'exportAsStl',
  'more'
]

/** The parts whose name is also the title over a group of fields in Properties. */
const FIELD_GROUPS = ['bins', 'shapes']

describe('names', () => {
  it.each(Object.entries(lists))('has the ids and names of %s as written out here', (key, list) => {
    expect(list.map(({ id, name }) => [id, name])).toEqual(WRITTEN_OUT[key])
  })

  it('has the names commands take on a bin as written out here', () => {
    const targetNames = commands.flatMap(({ id, targetNames }) =>
      targetNames ? [[id, targetNames]] : []
    )
    expect(Object.fromEntries(targetNames)).toEqual(TARGET_NAMES_WRITTEN_OUT)
  })

  it.each(Object.entries(lists))('gives each of %s an id of its own', (_, list) => {
    expect(repeated(list.map(({ id }) => id))).toEqual([])
  })

  it('keeps the ids of menus and commands apart, since a menu item is found by either', () => {
    expect(repeated([...menuIds, ...commands.map(({ id }) => id)])).toEqual([])
  })

  it('writes every name out, with no space before or after it', () => {
    const names = [
      ...Object.values(lists).flatMap((list) => list.map(({ name }) => name)),
      ...commands.flatMap(namesOf)
    ]
    expect(names.filter((name) => name === '' || name !== name.trim())).toEqual([])
  })

  it('says “space” for what the project has to fit in, and “drawer” in no name', () => {
    // The ids keep `drawer`, as the code and the project file do: only what is read changed.
    const names = [
      ...Object.values(lists).flatMap((list) => list.map(({ name }) => name)),
      ...commands.flatMap(namesOf)
    ]
    expect(names.filter((name) => /drawer/i.test(name))).toEqual([])
    const nameOf = (id: string): string | undefined =>
      [...sections, ...commands].find((named) => named.id === id)?.name
    expect(['inTheDrawer', 'drawerProperties', 'addDrawer'].map(nameOf)).toEqual([
      'In the space',
      'Space properties',
      'Set size'
    ])
  })

  it('says “Print” for the view of what will be printed, and “preview” in no name', () => {
    // The id stays `review`, as the window remembers it: only what is read changed.
    const names = [
      ...Object.values(lists).flatMap((list) => list.map(({ name }) => name)),
      ...commands.flatMap(namesOf)
    ]
    expect(names.filter((name) => /preview/i.test(name))).toEqual([])
    expect(lists.MODES.find(({ id }) => id === 'review')?.name).toBe('Print')
  })

  it('gives each tool, mode, view, panel and tab a name no other has', () => {
    for (const list of [
      lists.TOOLS,
      lists.MODES,
      lists.PRINT_VIEWS,
      lists.PANELS,
      lists.LEFT_TABS
    ]) {
      expect(repeated(list.map(({ name }) => name))).toEqual([])
    }
  })

  it('gives each part of a panel a name no other part of that panel has', () => {
    for (const panel of ['left', 'properties'] as const) {
      const parts = sections.filter(({ panels }) => panels.includes(panel))
      expect(parts.length, panel).toBeGreaterThan(0)
      expect(repeated(parts.map(({ name }) => name)), panel).toEqual([])
    }
  })

  it('puts each part in a panel, and a title with a count in the left one', () => {
    for (const { id, panels, counted } of sections) {
      expect(panels.length, id).toBeGreaterThan(0)
      expect(repeated(panels), id).toEqual([])
      if (counted) expect(panels, id).toContain('left')
    }
  })

  it('titles a group of fields only in Properties, and only with the names written out here', () => {
    const groups = sections.filter(({ fieldGroup }) => fieldGroup)
    expect(groups.map(({ id }) => id)).toEqual(FIELD_GROUPS)
    for (const { id, panels } of groups) expect(panels, id).toContain('properties')
  })

  it('offers each command in a menu, but for the ones that are only a button', () => {
    const inNoMenu = commands.filter(({ menus }) => menus.length === 0).map(({ id }) => id)
    expect(inNoMenu).toEqual(BUTTONS_ONLY)
  })

  it('offers each command in menus that exist, and in at most one of the menu bar', () => {
    for (const { id, menus } of commands) {
      expect(repeated(menus), id).toEqual([])
      expect(
        menus.filter((place) => !OTHER_PLACES.includes(place) && !menuIds.includes(place)),
        id
      ).toEqual([])
      expect(menus.filter((place) => !OTHER_PLACES.includes(place)).length, id).toBeLessThanOrEqual(
        1
      )
    }
  })

  it('gives each item of a menu a name no other item of that menu has', () => {
    for (const place of [...menuIds, ...OTHER_PLACES]) {
      const items = commands.filter(({ menus }) => menus.some((menu) => menu === place))
      expect(items.length, place).toBeGreaterThan(0)
      expect(repeated(items.flatMap(namesOf)), place).toEqual([])
    }
  })

  it('names the commands that are a button on the tool rail as written out here', () => {
    expect(RAIL_NAMES).toEqual(RAIL_NAMES_WRITTEN_OUT)
    expect(
      Object.fromEntries(commands.flatMap(({ id, rail }) => (rail ? [[id, rail]] : [])))
    ).toEqual(RAIL_NAMES_WRITTEN_OUT)
  })

  it('gives each button of the tool rail a name no other has, since it is found by it', () => {
    const more = commands.find(({ id }) => id === 'more')!.name
    const names = [...TOOLS.map(({ name }) => name), ...Object.values(RAIL_NAMES), more]
    expect(repeated(names)).toEqual([])
    expect(names.filter((name) => name === '' || name !== name.trim() || /\s/.test(name))).toEqual(
      []
    )
  })

  it('lists under More the commands written out here, in the order of the menus', () => {
    expect(MORE_COMMANDS).toEqual(MORE_WRITTEN_OUT)
    // The order of the menu bar: Edit's items, then Arrange's, each in the order it lists them.
    const inMenuOrder = menuIds.flatMap((menu) =>
      commands.filter(({ menus }) => menus.some((place) => place === menu)).map(({ id }) => id)
    )
    expect(inMenuOrder.filter((id) => MORE_WRITTEN_OUT.includes(id))).toEqual(MORE_WRITTEN_OUT)
  })

  it('lists under More, and puts on the rail, only commands a menu offers too', () => {
    for (const id of [...MORE_WRITTEN_OUT, ...Object.keys(RAIL_NAMES_WRITTEN_OUT)]) {
      const { menus } = commands.find((command) => command.id === id)!
      expect(
        menus.filter((place) => place !== 'more'),
        id
      ).not.toEqual([])
    }
  })
})
