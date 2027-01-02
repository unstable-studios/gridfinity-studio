/**
 * The names a person reads in the window: its tools, modes, panels with their tabs and sections,
 * its menus and the commands in them. Each is written here once. The components show them from here, and
 * the end-to-end helpers (`e2e/app.ts`) find things by them, so a spec names a tool, a mode or a
 * command by its id, and renaming one is a change to this file alone.
 *
 * Data only, with nothing imported, so every process and the tests can read it. An icon, a
 * shortcut and what a command does belong to whatever shows or runs it. A sentence that mentions
 * a name (a hint, a notice, a tooltip with more words) is written where it is shown.
 */

interface Named {
  id: string
  name: string
}

/** Each name of `list` by its id. */
function namesById<T extends readonly Named[]>(list: T): Record<T[number]['id'], string> {
  return Object.fromEntries(list.map(({ id, name }) => [id, name])) as Record<
    T[number]['id'],
    string
  >
}

/**
 * The tools, in the order the tool rail offers them, which is the outline's, outermost first.
 * Which of them the rail holds follows the selection (`lib/tool-rail.ts`); the rest are under
 * More. `baseplate` draws baseplates (spec 014); whether baseplates are being worked on is
 * another fact (`hooks/useBaseplateWork.ts`).
 */
export const TOOLS = [
  { id: 'select', name: 'Select' },
  { id: 'baseplate', name: 'Baseplate' },
  { id: 'bin', name: 'Bin' },
  { id: 'rectangle', name: 'Rectangle' },
  { id: 'circle', name: 'Ellipse' },
  { id: 'polygon', name: 'Polygon' },
  { id: 'divider', name: 'Divider' }
] as const satisfies readonly Named[]

export type ToolId = (typeof TOOLS)[number]['id']
export const TOOL_NAMES = namesById(TOOLS)

/** What the window shows: the layout to edit, or the 3D view of what will be exported. */
export const MODES = [
  { id: 'layout', name: 'Design' },
  { id: 'review', name: 'Print' }
] as const satisfies readonly Named[]

export type ModeId = (typeof MODES)[number]['id']
export const MODE_NAMES = namesById(MODES)

/** What Print shows: everything where it is in Design, or laid out on print plates. */
export const PRINT_VIEWS = [
  { id: 'layout', name: 'Layout' },
  { id: 'plates', name: 'Plates' }
] as const satisfies readonly Named[]

export type PrintViewId = (typeof PRINT_VIEWS)[number]['id']
export const PRINT_VIEW_NAMES = namesById(PRINT_VIEWS)

/**
 * The named areas of the window: the rail of tools beside the left panel, and the two panels
 * over the canvas. The panel down the left side has no name of its own.
 */
export const PANELS = [
  { id: 'tools', name: 'Tools' },
  { id: 'properties', name: 'Properties' },
  { id: 'history', name: 'History' }
] as const satisfies readonly Named[]

export type PanelId = (typeof PANELS)[number]['id']
export const PANEL_NAMES = namesById(PANELS)

/**
 * The tabs at the top of the left panel in Design, under the project's name: the outline of the
 * project, and the library of things to add to it. Print's panel has none.
 */
export const LEFT_TABS = [
  { id: 'outline', name: 'Outline' },
  { id: 'library', name: 'Library' }
] as const satisfies readonly Named[]

export type LeftTabId = (typeof LEFT_TABS)[number]['id']
export const LEFT_TAB_NAMES = namesById(LEFT_TABS)

interface Section extends Named {
  /**
   * Every panel that shows it: the one down the left side, Properties, or both. The end-to-end
   * helpers look for a title in its panel (`e2e/app.ts`).
   */
  panels: readonly ('left' | 'properties')[]
  /**
   * Its title in the left panel is followed by a count, "Bins (2)", and never reads as the name
   * alone there.
   */
  counted?: true
  /**
   * In Properties it is the title over a group of fields, with bins and shapes selected together:
   * the fields only the one kind has.
   */
  fieldGroup?: true
}

/**
 * The titled parts of a panel, the left panel's first: the ones its Outline tab lists in Design,
 * in its order (the space the project goes in, `drawer` in code and in the file, the baseplates,
 * the bins with what is in them, and what is in no bin), then Print's. Bins and Shapes are
 * also, in Properties with bins and shapes selected together, the titles over the fields only the
 * one kind has. Properties also has a part named for the Arrange menu, which holds the same
 * commands. The Library tab's list is titled by the library's own categories
 * (`lib/pocket-library.ts`), which are data and not here.
 */
export const SECTIONS = [
  { id: 'space', name: 'Space', panels: ['left'] },
  { id: 'baseplates', name: 'Baseplates', panels: ['left'], counted: true },
  { id: 'bins', name: 'Bins', panels: ['left', 'properties'], counted: true, fieldGroup: true },
  { id: 'notInBin', name: 'Not in a bin', panels: ['left'], counted: true },
  { id: 'printer', name: 'Printer', panels: ['left'] },
  { id: 'plates', name: 'Plates', panels: ['left'], counted: true },
  { id: 'shapes', name: 'Shapes', panels: ['properties'], fieldGroup: true },
  { id: 'binProperties', name: 'Bin properties', panels: ['properties'] },
  { id: 'shapeProperties', name: 'Shape properties', panels: ['properties'] },
  { id: 'dividerProperties', name: 'Divider properties', panels: ['properties'] },
  { id: 'patternProperties', name: 'Pattern properties', panels: ['properties'] },
  { id: 'groupProperties', name: 'Group properties', panels: ['properties'] },
  { id: 'baseplateProperties', name: 'Baseplate properties', panels: ['properties'] },
  { id: 'padding', name: 'Padding', panels: ['properties'] },
  { id: 'features', name: 'Features', panels: ['properties'] },
  { id: 'inTheDrawer', name: 'In the space', panels: ['properties'] },
  { id: 'drawerProperties', name: 'Space properties', panels: ['properties'] },
  { id: 'fill', name: 'Fill', panels: ['properties'] },
  { id: 'join', name: 'Join', panels: ['properties'] }
] as const satisfies readonly Section[]

export type SectionId = (typeof SECTIONS)[number]['id']
export const SECTION_NAMES = namesById(SECTIONS)

/** The menus of the menu bar, in its order. */
export const MENUS = [
  { id: 'file', name: 'File' },
  { id: 'edit', name: 'Edit' },
  { id: 'arrange', name: 'Arrange' },
  { id: 'help', name: 'Help' }
] as const satisfies readonly Named[]

export type MenuId = (typeof MENUS)[number]['id']
export const MENU_NAMES = namesById(MENUS)

/**
 * Where a command is offered: a menu of the menu bar, the right-click menu, or the menu that
 * More on the tool rail opens.
 */
export type MenuPlace = MenuId | 'context' | 'more'

/**
 * What an align or distribute command works on when that is not the selection as it stands: one
 * pocket in its bin, or all the pockets of a bin.
 */
export type BinTarget = 'shapeInBin' | 'binPockets'

export interface Command extends Named {
  /**
   * Every menu that offers it, a submenu counting as its menu. At most one is in the menu bar,
   * and none at all for a command that is only a button.
   */
  menus: readonly MenuPlace[]
  /** What it is called instead where it works on a bin, for the commands that change name. */
  targetNames?: Partial<Record<BinTarget, string>>
  /**
   * What it is called on the tool rail, for a command that is a button there for the selections
   * it fits: one word under an icon.
   */
  rail?: string
}

/**
 * Every command a menu offers, in menu order: the menu bar's from File to Help, then what only
 * the right-click menu has, then the ones that are only a button: Set size under Space; Add
 * beside Baseplates and beside Bins in the left panel, which shows and hides the row one is added
 * from; Add baseplate and Add bin, the buttons in those rows; two in Properties; the two formats
 * that Export in the top bar opens; and More, the last button of the tool rail. An item that
 * only opens a submenu is here too, before what is in it, and so is the line a submenu shows
 * when it has nothing to list.
 *
 * The menu More opens (`more`) lists the tools the rail has no room for, then those of its
 * commands that can run on the selection, in this order. Three commands are also a button on the
 * rail, under the name `rail` gives them (`lib/tool-rail.ts` has which selection gets which).
 *
 * Not here, since they are not commands with a name of their own: the examples under New from
 * example, which are named where they are made (`lib/example-projects.ts`), the files under Open
 * recent, the bins under Move to bin, "Put in 3 bins" for more than one bin, and Help's lines
 * about the version and updates (`lib/update-menu.ts`).
 */
export const COMMANDS = [
  { id: 'newProject', name: 'New project', menus: ['file'] },
  { id: 'newFromExample', name: 'New from example', menus: ['file'] },
  { id: 'openProject', name: 'Open project…', menus: ['file'] },
  { id: 'openRecent', name: 'Open recent', menus: ['file'] },
  { id: 'noRecentProjects', name: 'No recent projects', menus: ['file'] },
  { id: 'save', name: 'Save', menus: ['file'] },
  { id: 'saveAs', name: 'Save as…', menus: ['file'] },
  { id: 'importSvg', name: 'Import SVG…', menus: ['file'] },
  { id: 'export', name: 'Export', menus: ['file'] },
  { id: 'exportStl', name: 'STL…', menus: ['file'] },
  { id: 'export3mf', name: '3MF…', menus: ['file'] },

  { id: 'undo', name: 'Undo', menus: ['edit'] },
  { id: 'redo', name: 'Redo', menus: ['edit'] },
  { id: 'showHistory', name: 'Show history', menus: ['edit'] },
  { id: 'hideHistory', name: 'Hide history', menus: ['edit'] },
  { id: 'hideOutline', name: 'Hide outline', menus: ['edit'] },
  { id: 'showOutline', name: 'Show outline', menus: ['edit'] },
  { id: 'cut', name: 'Cut', menus: ['edit', 'context'] },
  { id: 'copy', name: 'Copy', menus: ['edit', 'context'] },
  { id: 'paste', name: 'Paste', menus: ['edit', 'context'] },
  { id: 'selectAll', name: 'Select all', menus: ['edit', 'context'] },
  { id: 'pattern', name: 'Pattern…', menus: ['edit', 'context', 'more'], rail: 'Pattern' },
  { id: 'unlockPattern', name: 'Unlock pattern', menus: ['edit', 'context', 'more'] },
  { id: 'group', name: 'Group', menus: ['edit', 'context', 'more'], rail: 'Group' },
  { id: 'ungroup', name: 'Ungroup', menus: ['edit', 'context', 'more'] },
  { id: 'preferences', name: 'Preferences…', menus: ['edit'] },

  { id: 'align-left', name: 'Align left', menus: ['arrange', 'context'] },
  {
    id: 'align-centerX',
    name: 'Align horizontal centers',
    menus: ['arrange', 'context'],
    targetNames: {
      shapeInBin: 'Center horizontally in bin',
      binPockets: 'Center pockets horizontally'
    }
  },
  { id: 'align-right', name: 'Align right', menus: ['arrange', 'context'] },
  { id: 'align-top', name: 'Align top', menus: ['arrange', 'context'] },
  {
    id: 'align-centerY',
    name: 'Align vertical centers',
    menus: ['arrange', 'context'],
    targetNames: {
      shapeInBin: 'Center vertically in bin',
      binPockets: 'Center pockets vertically'
    }
  },
  { id: 'align-bottom', name: 'Align bottom', menus: ['arrange', 'context'] },
  {
    id: 'distribute-horizontal',
    name: 'Distribute horizontally',
    menus: ['arrange', 'context'],
    targetNames: { binPockets: 'Distribute pockets horizontally' }
  },
  {
    id: 'distribute-vertical',
    name: 'Distribute vertically',
    menus: ['arrange', 'context'],
    targetNames: { binPockets: 'Distribute pockets vertically' }
  },
  { id: 'arrangePocketRows', name: 'Arrange pockets in rows', menus: ['arrange', 'more'] },
  { id: 'joinBins', name: 'Join bins', menus: ['arrange', 'context', 'more'] },
  { id: 'autoArrange', name: 'Auto-arrange bins…', menus: ['arrange', 'more'] },

  { id: 'userGuide', name: 'User guide', menus: ['help'] },
  { id: 'sourceCode', name: 'Source code', menus: ['help'] },
  { id: 'reportBug', name: 'Report a bug', menus: ['help'] },
  { id: 'about', name: 'About Gridfinity Studio', menus: ['help'] },

  { id: 'addBinHere', name: 'Add bin here', menus: ['context'] },
  { id: 'pasteHere', name: 'Paste here', menus: ['context'] },
  { id: 'rename', name: 'Rename', menus: ['context'] },
  { id: 'stackingLip', name: 'Stacking lip', menus: ['context'] },
  { id: 'addBinBeside', name: 'Add bin beside', menus: ['context'] },
  {
    id: 'addPocketFromLibrary',
    name: 'Add pocket from library…',
    menus: ['context'],
    rail: 'Library'
  },
  { id: 'size', name: 'Size', menus: ['context'] },
  { id: 'addColumn', name: 'Add a column', menus: ['context'] },
  { id: 'removeColumn', name: 'Remove a column', menus: ['context'] },
  { id: 'addRow', name: 'Add a row', menus: ['context'] },
  { id: 'removeRow', name: 'Remove a row', menus: ['context'] },
  { id: 'taller', name: 'Taller', menus: ['context'] },
  { id: 'shorter', name: 'Shorter', menus: ['context'] },
  { id: 'exportThisBin', name: 'Export this bin…', menus: ['context'] },
  { id: 'depth', name: 'Depth', menus: ['context'] },
  { id: 'fullDepth', name: 'Full depth', menus: ['context'] },
  { id: 'threeQuarterDepth', name: 'Three quarters', menus: ['context'] },
  { id: 'halfDepth', name: 'Half', menus: ['context'] },
  { id: 'quarterDepth', name: 'One quarter', menus: ['context'] },
  { id: 'moveToBin', name: 'Move to bin', menus: ['context'] },
  { id: 'takeOutOfBin', name: 'Take out of bin', menus: ['context'] },
  { id: 'putInBin', name: 'Put in a bin', menus: ['context'] },
  { id: 'duplicate', name: 'Duplicate', menus: ['context'] },
  { id: 'resetView', name: 'Reset view', menus: ['context'] },
  { id: 'delete', name: 'Delete', menus: ['context'] },
  { id: 'addDrawer', name: 'Set size', menus: [] },
  { id: 'add', name: 'Add', menus: [] },
  { id: 'addBaseplate', name: 'Add baseplate', menus: [] },
  { id: 'addBin', name: 'Add bin', menus: [] },
  { id: 'arrangeInRows', name: 'Arrange in rows', menus: [] },
  { id: 'deleteSelected', name: 'Delete selected', menus: [] },
  { id: 'exportAs3mf', name: 'Export 3MF…', menus: [] },
  { id: 'exportAsStl', name: 'Export STL…', menus: [] },
  { id: 'more', name: 'More', menus: [] }
] as const satisfies readonly Command[]

type ListedCommand = (typeof COMMANDS)[number]

export type CommandId = ListedCommand['id']
export const COMMAND_NAMES = namesById(COMMANDS)

/** The commands that are also a button on the tool rail. */
export type RailCommandId = Extract<ListedCommand, { rail: string }>['id']

/** What the tool rail calls each of them. */
export const RAIL_NAMES = Object.fromEntries(
  COMMANDS.flatMap((command) => ('rail' in command ? [[command.id, command.rail]] : []))
) as Record<RailCommandId, string>

/** The commands More on the tool rail offers. */
export type MoreCommandId = {
  [C in ListedCommand as C['id']]: 'more' extends C['menus'][number] ? C['id'] : never
}[CommandId]

/** Those commands, in menu order. */
export const MORE_COMMANDS = COMMANDS.filter((command) =>
  (command.menus as readonly MenuPlace[]).includes('more')
).map(({ id }) => id) as MoreCommandId[]
