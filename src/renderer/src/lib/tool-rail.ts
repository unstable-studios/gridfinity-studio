/**
 * What the tool rail holds (`components/ToolRail.tsx`). Select is first and the rest follows what
 * is selected: with nothing selected every tool, otherwise the tools that fit the kind of thing
 * selected and More, which lists the other tools and then the commands that can run on the
 * selection. A tool or command on the rail that can't run yet stays there, dimmed, with its
 * reason.
 *
 * `toolRail` decides all of it from plain facts, so it is tested as a table and the rail only
 * draws its answer. It is not told which tool is active: the rail changes when the selection
 * does, never when a tool is picked. The tool follows the rail the other way round
 * (`toolAfterChange`): one the rail no longer offers after a change goes back to Select. The
 * tools and the commands are the ones `names.ts` lists.
 */
import { MORE_COMMANDS, TOOL_NAMES, TOOLS } from '../../../shared/names'
import type { MoreCommandId, RailCommandId, ToolId } from '../../../shared/names'
import { NO_LIBRARY_BIN_TEXT } from './library-pockets'

/** How many of each kind of thing are selected. A baseplate or the space counts as none. */
export interface RailSelection {
  /** Bins that take pockets. */
  solidBins: number
  /** Bins that are walls and a floor, and take dividers. */
  hollowBins: number
  /** Pockets, a pattern counting as one. */
  pockets: number
  dividers: number
}

export const NOTHING_SELECTED: RailSelection = {
  solidBins: 0,
  hollowBins: 0,
  pockets: 0,
  dividers: 0
}

export interface RailFacts {
  /** Whether baseplates are being worked on (`useWorkingOnBaseplates`). */
  baseplates: boolean
  selection: RailSelection
  /** Whether the layout has a hollow bin, selected or not. */
  hasHollowBin: boolean
  /** Whether the selection is one bin, or is all in one, so the library has a bin to add to. */
  hasLibraryBin: boolean
  /** The commands of More that can run on the selection now. */
  canRun: Record<MoreCommandId, boolean>
  /** Why the rail's own commands can't run, as their menu items say it. Null when they can. */
  reasons: Record<Extract<RailCommandId, MoreCommandId>, string | null>
}

export type RailItemId = ToolId | RailCommandId

/** A button of the rail, or a tool under More. */
export interface RailItem {
  id: RailItemId
  /** It can't run yet: it is dimmed, and picking it does nothing. */
  dimmed: boolean
  /** Why it can't, and what to do about it. */
  reason: string | null
}

export interface Rail {
  /** The rail's buttons from the top, in the groups a line is drawn between. More is not one. */
  groups: RailItem[][]
  /**
   * What More lists: the tools the rail doesn't hold, then the commands that can run. Null when
   * the rail holds every tool, and so has no More.
   */
  more: { tools: RailItem[]; commands: MoreCommandId[] } | null
}

/** The selections the rail tells apart. */
export type RailKind =
  'nothing' | 'baseplates' | 'bins' | 'hollowBins' | 'pockets' | 'dividers' | 'mixed'

/**
 * Which rail a selection gets. Work on baseplates decides first, with or without a selection.
 * Bins are `hollowBins` only when every one of them is hollow, since one solid bin among them
 * still takes pockets. Things of more than one kind get no tools of their own.
 */
export function railKind({ baseplates, selection }: RailFacts): RailKind {
  if (baseplates) return 'baseplates'
  const { solidBins, hollowBins, pockets, dividers } = selection
  const bins = solidBins + hollowBins
  const kinds = [bins, pockets, dividers].filter((count) => count > 0).length
  if (kinds === 0) return 'nothing'
  if (kinds > 1) return 'mixed'
  if (pockets > 0) return 'pockets'
  if (dividers > 0) return 'dividers'
  return solidBins > 0 ? 'bins' : 'hollowBins'
}

const POCKET_TOOLS = ['rectangle', 'circle', 'polygon'] as const

/**
 * The rail for each kind of selection, in groups: a line is drawn between two of them. The
 * first four are drawn on screen 8 of `docs/design/phase-1-outline.html`, and a hollow bin's is
 * in its notes. A divider gets its bin's, and a mix only Select: those two were left to the
 * builder (`docs/design/app-structure.md`).
 */
const RAILS: Record<RailKind, readonly (readonly RailItemId[])[]> = {
  nothing: [['select'], ['baseplate', 'bin'], POCKET_TOOLS, ['divider']],
  baseplates: [['select'], ['baseplate']],
  bins: [['select'], [...POCKET_TOOLS, 'addPocketFromLibrary'], ['divider']],
  hollowBins: [['select'], ['divider']],
  pockets: [['select'], [...POCKET_TOOLS, 'addPocketFromLibrary'], ['pattern', 'group']],
  dividers: [['select'], ['divider']],
  mixed: [['select']]
}

export const DIVIDER_NEEDS_HOLLOW_BIN = 'Make a bin hollow to add dividers to it.'
export const DIVIDER_NEEDS_THIS_BIN_HOLLOW = 'Make this bin hollow to add dividers to it.'
export const DIVIDER_NEEDS_ONE_BIN_HOLLOW = 'Make one of these bins hollow to add dividers to it.'

/**
 * Why Divider is dimmed, or null when it is not. With bins selected it goes by them, as the
 * design has it: one of them has to be hollow. A selected divider is in a hollow bin already.
 * Otherwise it goes by the whole layout.
 *
 * The tool itself asks for less: picked, it draws in any hollow bin a drag starts in, and in the
 * one selected hollow bin for a drag that starts outside one (`dividerBin` in
 * `draw-divider.ts`). So with a solid bin selected it would still draw in another bin, while its
 * button says it can't. That is why a picked tool the rail dims goes back to Select
 * (`toolAfterChange`): what is pressed is then never dimmed.
 */
function dividerReason(kind: RailKind, facts: RailFacts): string | null {
  if (kind === 'dividers') return null
  if (kind === 'bins' || kind === 'hollowBins') {
    const { solidBins, hollowBins } = facts.selection
    if (hollowBins > 0) return null
    return solidBins === 1 ? DIVIDER_NEEDS_THIS_BIN_HOLLOW : DIVIDER_NEEDS_ONE_BIN_HOLLOW
  }
  return facts.hasHollowBin ? null : DIVIDER_NEEDS_HOLLOW_BIN
}

const isMoreCommand = (id: RailItemId): id is Extract<RailCommandId, MoreCommandId> =>
  (MORE_COMMANDS as readonly string[]).includes(id)

/** What the rail holds for these facts, and what is under More. */
export function toolRail(facts: RailFacts): Rail {
  const kind = railKind(facts)

  const item = (id: RailItemId): RailItem => {
    let reason: string | null = null
    if (id === 'divider') reason = dividerReason(kind, facts)
    else if (id === 'addPocketFromLibrary')
      reason = facts.hasLibraryBin ? null : NO_LIBRARY_BIN_TEXT
    else if (isMoreCommand(id)) {
      return { id, dimmed: !facts.canRun[id], reason: facts.canRun[id] ? null : facts.reasons[id] }
    }
    return { id, dimmed: reason !== null, reason }
  }

  const groups = RAILS[kind].map((group) => group.map(item))
  const held = new Set<string>(groups.flat().map(({ id }) => id))
  const rest = TOOLS.filter(({ id }) => !held.has(id))
  if (rest.length === 0) return { groups, more: null }
  return {
    groups,
    more: {
      tools: rest.map(({ id }) => item(id)),
      commands: MORE_COMMANDS.filter((id) => !held.has(id) && facts.canRun[id])
    }
  }
}

/**
 * What the picked tool goes by: the rail as it stands, and what is selected. The work on
 * baseplates is in the rail, which is theirs alone while it lasts.
 */
export interface RailMoment {
  rail: Rail
  selectedIds: readonly string[]
}

/** The rail's buttons as a person sees them: which they are, and which of them are dimmed. */
const buttonsOf = (rail: Rail): string =>
  rail.groups
    .flat()
    .map(({ id, dimmed }) => (dimmed ? `${id}*` : id))
    .join(' ')

/**
 * The tool to have now, given the one that was picked and the moment it was last asked at
 * (`useToolRail` asks after every change).
 *
 * While the selection and the rail's buttons are as they were, it is the picked tool: picking a
 * tool changes neither, so a pick never sends the tool back, and a tool picked from More, which
 * has no button on the rail, stays picked until it is used.
 *
 * Once the selection has changed, or the rail's buttons have (other buttons, or other ones
 * dimmed, as when a selected bin is made hollow), the picked tool stays only while the rail
 * holds it and doesn't dim it. Otherwise the tool is Select. What is pressed is then a button
 * that can run, and the next drag does what the rail shows. The app does the same elsewhere: a
 * tool goes back to Select once it has drawn, and when work on baseplates leaves it nothing to
 * draw on (`useBaseplateWorkRules`).
 */
export function toolAfterChange(picked: ToolId, before: RailMoment, now: RailMoment): ToolId {
  const changed =
    before.selectedIds.join(' ') !== now.selectedIds.join(' ') ||
    buttonsOf(before.rail) !== buttonsOf(now.rail)
  if (!changed) return picked
  const button = now.rail.groups.flat().find(({ id }) => id === picked)
  return button && !button.dimmed ? picked : 'select'
}

/**
 * Whether the picked tool is one More lists, and so has no button of its own to show as
 * pressed: More is then drawn as the pressed button.
 */
export function pickedUnderMore(picked: ToolId, rail: Rail): boolean {
  return rail.more?.tools.some(({ id }) => id === picked) ?? false
}

/**
 * What More says of the tool it stands for, to a screen reader: its description, since its name
 * stays More. "Chosen" is the help's word for a tool.
 */
export const pickedToolText = (tool: ToolId): string => `The ${TOOL_NAMES[tool]} tool is chosen.`
