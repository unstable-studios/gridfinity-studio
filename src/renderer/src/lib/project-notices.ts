/**
 * Notices for project file operations. Called from the project store, so the
 * outcome of a save, open or export is always shown, whichever control
 * started it. Rendered by the <Toaster /> in App.
 */
import { toast } from '@unstable-studios/ui'
import { BIN_AREA_LIMIT_TEXT, BIN_HEIGHT_LIMIT_TEXT } from '../../../shared/bin-limits'
import { numberText } from '../../../shared/file-limits'
import type { FailureReason } from '../../../shared/types/results'
import { itemNoun } from './export-items'
import type { ExportItem } from './export-items'
import { describeFileError } from './file-errors'
import { JOIN_GAP } from './join-lines'
import type { LimitedDefault } from './new-project-defaults'
import type { LeftOutKind, NotAppliedKind, SvgDrawing, SvgProblem } from './svg-drawing'

/**
 * Failures stay until dismissed; they may need reading twice. Each kind has
 * one id, so retrying a failing action updates its notice instead of
 * stacking copies.
 */
function untilDismissed(id: string): { id: string; duration: number } {
  return { id, duration: Infinity }
}

/**
 * The first problem in a validation report, to end a notice with. The whole report goes to
 * the console for whoever looks into it.
 */
function firstProblem(detail: string | undefined): string {
  if (!detail) return ''
  console.warn(detail)
  const first = detail.split('\n').find((line) => line.trimStart().startsWith('\u2022'))
  return first ? ` Details: ${first.replace(/^\s*\u2022\s*/, '')}` : ''
}

export function notifySaveFailed(
  reason: FailureReason | undefined,
  detail: string | undefined
): void {
  toast.error('Couldn’t save the project', {
    description:
      reason === 'invalid'
        ? `Something in it isn’t valid. Undo your last change, or correct it in Edit > Preferences, then save again.${firstProblem(detail)}`
        : describeFileError(detail),
    ...untilDismissed('save-failed')
  })
}

/** Settings kept for new projects were past what a project can hold, and are changed. */
export function notifyDefaultsLimited(limited: readonly LimitedDefault[]): void {
  const one = limited.length === 1
  const changes = limited.map(
    ({ name, from, to }) => `${name} ${numberText(from)} mm is now ${numberText(to)} mm.`
  )
  toast.info('Your settings for new projects changed', {
    description: `${changes.join(' ')} To change ${one ? 'it' : 'them'}, choose Edit > Preferences.`,
    ...untilDismissed('defaults-limited')
  })
}

export function notifyOpenFailed(
  reason: FailureReason | undefined,
  detail: string | undefined
): void {
  const description =
    reason === 'too-new'
      ? 'It was made with a newer version of Gridfinity Studio. Update the app, then open it again.'
      : reason === 'too-old'
        ? 'It was made with an early version of Gridfinity Studio and can’t be opened.'
        : reason === 'over-limits'
          ? `Its patterns go past what Gridfinity Studio can open. Change them in the file to fit, then open it again.${firstProblem(detail)}`
          : reason === 'invalid'
            ? `It isn’t a Gridfinity Studio project, or it is damaged.${firstProblem(detail)}`
            : describeFileError(detail)
  toast.error('Couldn’t open that file', { description, ...untilDismissed('open-failed') })
}

/** `written` is how far an export of several files got, such as "2 of 5". */
export function notifyExportFailed(detail: string | undefined, written?: string): void {
  toast.error('Couldn’t export', {
    description: (written ? `Wrote ${written} files. ` : '') + describeFileError(detail),
    ...untilDismissed('export-failed')
  })
}

/** There is not enough room to make a file. `several` is whether it was to hold several items. */
export function notifyExportTooLarge(several: boolean): void {
  toast.error('Couldn’t export', {
    description: several
      ? 'Too large for one file. Choose File per item, or check fewer items.'
      : 'Too large for a file. Make it smaller in Design, or split it.',
    ...untilDismissed('export-failed')
  })
}

/** Said where bins and the baseplates under them go into one file. */
export const BINS_IN_PLACE_TEXT =
  'This file shows bins in place on their baseplates. To print them, choose File per plate.'

/** The same, about a file that has just been written. */
export function notifyBinsInPlace(): void {
  toast.info('Bins are in place on their baseplates', {
    description: 'To print them, choose File per plate in Export.'
  })
}

/** `what` is a file name, or a count and folder such as "3 files to Parts". */
export function notifyExported(what: string): void {
  toast.success(`Exported ${what}`)
}

/** How each kind is listed: one of it, and several. */
type KindNames<Kind extends string> = Record<Kind, [one: string, several: string]>

/** What was left out of an import, by how it is listed: one of it, and several. */
const LEFT_OUT: KindNames<LeftOutKind> = {
  text: ['text', 'text'],
  image: ['1 image', 'images'],
  object: ['1 embedded object', 'embedded objects'],
  line: ['1 open line', 'open lines'],
  page: ['the white background', 'the white background'],
  far: ['1 shape more than 100 m away', 'shapes more than 100 m away'],
  hidden: ['1 hidden shape', 'hidden shapes'],
  link: ['1 linked shape', 'linked shapes'],
  damaged: ['1 unreadable shape', 'unreadable shapes'],
  group: ['1 unreadable group', 'unreadable groups']
}

/** What an import ignored, though what it was on came in. */
const NOT_APPLIED: KindNames<NotAppliedKind> = {
  clip: ['clipping', 'clipping'],
  style: ['1 style rule', 'style rules'],
  transform: ['a transform of the whole drawing', 'a transform of the whole drawing']
}

/** Lines with ends farther apart than this were likely never meant to meet, in mm. */
const NEAR_MISS = 5

const mm = (value: number): string => value.toLocaleString('en-US', { maximumFractionDigits: 1 })

type LeftOut = Pick<SvgDrawing, 'leftOut' | 'closestEnds'>

/**
 * " Left out: text and 2 images." Empty when nothing was. For lines that all but meet it says
 * how far apart they are, since the gap is easily too small to see.
 */
function leftOutText({ leftOut, closestEnds }: LeftOut): string {
  // Nothing tells a white part that fills the page from a background.
  const page = leftOut.page
    ? ' If the white background is your part, draw a line around it and import the file again.'
    : ''
  const list = listText('Left out', LEFT_OUT, leftOut) + page
  if (closestEnds === null || closestEnds > NEAR_MISS) return list
  const apart = closestEnds < 0.1 ? 'under 0.1' : mm(closestEnds)
  return `${list} The closest line ends are ${apart} mm apart. Up to ${JOIN_GAP} mm is joined.`
}

function listText<Kind extends string>(
  heading: string,
  names: KindNames<Kind>,
  counts: Partial<Record<Kind, number>>
): string {
  const parts = (Object.keys(names) as Kind[]).flatMap((kind) => {
    const count = counts[kind] ?? 0
    if (count === 0) return []
    const [one, several] = names[kind]
    if (count === 1 || one === several) return [one]
    return [`${count.toLocaleString('en-US')} ${several}`]
  })
  return parts.length === 0 ? '' : ` ${heading}: ${namesList(parts)}.`
}

/** What a file was read at whose size doesn't say. */
const ASSUMED = {
  px: ' The file has no size, so 1 unit was read as 1 px (0.26 mm).',
  pt: ' The file is from Illustrator and has no size, so 1 unit was read as 1 pt (0.35 mm).',
  'px-as-pt':
    ' The file is from Illustrator, which writes points as px, so 1 px was read as 1 pt (0.35 mm).'
}

/**
 * An SVG file's outlines were added. Its size is given, since the units in a file are easily
 * not the ones meant.
 */
export function notifyImported(file: string, drawing: SvgDrawing): void {
  const { outlines, width, height, holes, notches, notApplied, assumedUnit } = drawing
  const count = outlines.length === 1 ? '1 outline' : `${outlines.length} outlines`
  const inner =
    holes === 0
      ? ''
      : holes === 1
        ? ' 1 inner outline became a hole.'
        : ` ${holes} inner outlines became holes.`
  const cut =
    notches === 0
      ? ''
      : notches === 1
        ? ' 1 white shape became a notch.'
        : ` ${notches} white shapes became notches.`
  const unsized = assumedUnit ? ASSUMED[assumedUnit] : ''
  const left = leftOutText(drawing) + listText('Not applied', NOT_APPLIED, notApplied)
  const description = `${count}, ${mm(width)} × ${mm(height)} mm.${inner}${cut}${unsized}${left}`
  // Something to act on stays until it has been read.
  if (unsized || left) {
    toast.info(`Imported ${file}`, { description, ...untilDismissed('imported') })
  } else {
    toast.success(`Imported ${file}`, { description, id: 'imported', duration: 5000 })
  }
}

/** An SVG file is still being read. Shown until `dismissImporting`, or until it is canceled. */
export function notifyImporting(file: string, cancel: () => void): void {
  toast.loading(`Importing ${file}…`, {
    id: 'importing',
    action: { label: 'Cancel', onClick: cancel }
  })
}

export function dismissImporting(): void {
  toast.dismiss('importing')
}

/** Nothing in an SVG file could be added. */
export function notifySvgNotImported(
  file: string,
  problem: SvgProblem | 'no-outlines' | 'unexpected',
  left: LeftOut = { leftOut: {}, closestEnds: null }
): void {
  const description = {
    unexpected:
      'Something went wrong while importing it. Save it as a plain SVG, then import it again.',
    'not-svg': 'It isn’t an SVG file, or it is damaged.',
    entities:
      'It defines XML entities, which Gridfinity Studio doesn’t read. Save it as a plain SVG, then import it again.',
    'too-complex':
      'It has too many shapes or points. Simplify it or split it into several files, then import it again.',
    'too-slow':
      'It takes too long to read. Simplify it or split it into several files, then import it again.',
    'too-large':
      'It is more than 5 m in size. Set the units and page size in the drawing app, then import it again.',
    'too-far':
      'It is more than 100 m from the origin of the page. Move it onto the page in the drawing app, then import it again.',
    'no-outlines': `It has no closed outlines.${leftOutText(left)} Convert text to paths and close open lines, then import it again.`
  }[problem]
  toast.error(`Couldn’t import ${file}`, { description, ...untilDismissed('import-failed') })
}

/** The SVG file to import could not be read. */
export function notifySvgNotRead(
  reason: FailureReason | undefined,
  detail: string | undefined
): void {
  toast.error('Couldn’t import that file', {
    description:
      reason === 'too-large'
        ? 'It is larger than 10 MB. Take out images or simplify it, then import it again.'
        : describeFileError(detail),
    ...untilDismissed('import-failed')
  })
}

/**
 * A bin could not be resized: `blocker` is where it would grow, and nowhere nearby is free.
 * `blocker` is a bin's name, or "Another bin".
 */
export function notifyResizeBlocked(blocker: string): void {
  toast.error('Not enough room to resize', {
    description: `${blocker} is in the way. Move it, then try again.`,
    id: 'resize-blocked'
  })
}

/** The size that had no room is no longer asked for: the notice goes. */
export function dismissResizeBlocked(): void {
  toast.dismiss('resize-blocked')
}

/** A bin was moved so its new size would fit. `bin` is its name, or "The bin". */
export function notifyBinMoved(bin: string): void {
  toast.info(`${bin} moved to make room`, { id: 'bin-moved' })
}

/** The bin that moved is back where it was: the notice goes. */
export function dismissBinMoved(): void {
  toast.dismiss('bin-moved')
}

/** Shapes put in new bins were moved: where they were, their bin would have been on another. */
export function notifyShapesMovedForBins(count: number): void {
  toast.info(
    count === 1
      ? 'A shape moved to make room for its bin'
      : `${count} shapes moved to make room for their bins`,
    {
      id: 'shapes-moved-for-bins'
    }
  )
}

/**
 * The selected bins could not be joined: `blocker` is in the box the joined bin would cover.
 * `blocker` is a bin's name, or "Another bin".
 */
export function notifyJoinBlocked(blocker: string): void {
  toast.error('Couldn’t join the bins', {
    description: `${blocker} is in the way. Move it or select it too, then join again.`,
    id: 'join-blocked'
  })
}

/** The joined bin would be past the size limit. */
export function notifyJoinTooLarge(): void {
  toast.error('Couldn’t join the bins', {
    description: `The joined bin would be larger than ${BIN_AREA_LIMIT_TEXT}. Move the bins closer together or select fewer, then join again.`,
    id: 'join-too-large'
  })
}

/** `count` shapes were not put in a bin: it would be past the size limit. */
export function notifyBinTooLarge(count: number): void {
  const one = count === 1
  toast.error(`Couldn’t put ${one ? 'a shape' : `${count} shapes`} in a bin`, {
    description: `The bin would be larger than ${BIN_AREA_LIMIT_TEXT}. Make the ${one ? 'shape smaller' : 'shapes smaller or move them farther apart'}, then try again.`,
    id: 'bin-too-large'
  })
}

/** A bin past the size limit, from an older file, was not copied. */
export function notifyCopyTooLarge(): void {
  toast.error('Couldn’t copy a bin over the size limit', {
    description: `Make it ${BIN_AREA_LIMIT_TEXT} or smaller and at most ${BIN_HEIGHT_LIMIT_TEXT} high, then try again.`,
    id: 'copy-too-large'
  })
}

/**
 * A project just opened has bins past the size limit, from before there was one. `names` has
 * the name of each, or "Bin".
 */
export function notifyOverBinLimits(names: string[]): void {
  toast.warning(
    names.length === 1
      ? `${names[0]} is over the size limit`
      : `${names.length} bins are over the size limit`,
    {
      description: `The most is ${BIN_AREA_LIMIT_TEXT}, ${BIN_HEIGHT_LIMIT_TEXT} high. A larger bin keeps its size, and can be made smaller but not larger.`,
      ...untilDismissed('over-bin-limits')
    }
  )
}

/** Bins with dividers and bins with pockets can't be joined: `divided` and `pocketed` name one of each. */
export function notifyJoinMixed(divided: string, pocketed: string): void {
  toast.error('Couldn’t join the bins', {
    description: `${divided} has dividers and ${pocketed} has pockets. Remove one or the other, then join again.`,
    id: 'join-mixed'
  })
}

/** The Group shortcut did nothing. `hint` says why and what to do, as in the menus. */
export function notifyNotGrouped(hint: string): void {
  toast.info('Not grouped', { description: hint, id: 'not-grouped' })
}

/**
 * Joining bins deleted `count` patterns: patterns of a joined bin, and any pattern of those.
 * The joined bin is a new bin, so they have nothing left to repeat.
 */
export function notifyJoinDroppedPatterns(count: number): void {
  toast.info(
    count === 1
      ? 'Deleted a pattern of a bin you joined'
      : `Deleted ${count} patterns of the bins you joined`,
    {
      description:
        'The joined bin is a new bin and isn’t patterned. Undo to get back the bins you joined and their patterns.',
      id: 'join-patterns'
    }
  )
}

/**
 * A change was refused: the layout would hold more than `max` pockets, every copy counted.
 * `refused` is what was not done: pockets added, pockets moved, or a bin split.
 */
export function notifyPocketLimit(max: number, refused: 'added' | 'moved' | 'split'): void {
  const title = { added: 'Not added', moved: 'Not moved', split: 'Not split' }[refused]
  toast.error(`${title}: too many pockets`, {
    description: `A layout holds at most ${max.toLocaleString('en-US')} pockets, pattern copies included. Delete pockets or lower a pattern’s counts, then try again.`,
    id: 'pocket-limit'
  })
}

/**
 * Pockets were kept out of a hollow bin. `bin` is its name, or "the bin". `moved`: they were
 * dropped, moved, turned or resized there and went back; otherwise drawn, pasted or left out
 * when the bin was resized over them.
 */
export function notifyPocketsRefused(bin: string, moved: boolean): void {
  toast.error(`${moved ? 'Not moved' : 'Not added'}: ${bin} is hollow`, {
    description: `Turn off Hollow for ${bin} to add pockets to it.`,
    id: 'pockets-refused'
  })
}

/** "Bin 3", "Bin 3 and Tray", "Bin 3, Tray and Bin 5". */
function namesList(names: readonly string[]): string {
  return new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(names)
}

/**
 * Auto-arrange had no room for some bins on the print bed or in the drawer, and left them
 * where they were. `names` are their names, undefined for a bin with none. `groupsTooLarge` are
 * the names of the groups among them that are larger than the bed or the drawer, which only
 * ungrouping helps on a bed: a group isn't turned.
 */
export function notifyBinsLeftOut(
  names: ReadonlyArray<string | undefined>,
  into: 'bed' | 'drawer',
  rotationAllowed: boolean,
  groupsTooLarge: readonly string[] = []
): void {
  const one = names.length === 1
  const named = names.every((name) => name !== undefined)
  const who = named ? namesList(names as string[]) : one ? 'A bin' : `${names.length} bins`
  const place = into === 'bed' ? 'on the print bed' : 'in the drawer'
  const them = one ? 'it' : 'them'
  const groups = namesList(groupsTooLarge)
  const advice = groups
    ? into === 'drawer'
      ? `Make the drawer larger, or ungroup ${groups}.`
      : `Ungroup ${groups} to arrange ${groupsTooLarge.length === 1 ? 'its' : 'their'} bins one by one.`
    : into === 'drawer'
      ? rotationAllowed
        ? 'Make the drawer larger.'
        : 'Make the drawer larger, or allow rotation.'
      : rotationAllowed
        ? `Select ${them} and arrange again to fill another bed.`
        : `Allow rotation, or select ${them} and arrange again to fill another bed.`
  toast.info(`${who} ${one ? 'doesn’t' : 'don’t'} fit ${place}`, {
    description: `${one ? 'It’s' : 'They’re'} left where ${one ? 'it was' : 'they were'}. ${advice}`,
    id: 'bins-left-out'
  })
}

/**
 * Bins and baseplates too large for a print plate were left out of an export by plate.
 * `fitSmallerMargin` is how many of them fit with one.
 */
export function notifyNotOnPlates(
  items: ReadonlyArray<Pick<ExportItem, 'kind' | 'name'>>,
  fitSmallerMargin: number
): void {
  const one = items.length === 1
  const names = items.flatMap(({ name }) => name ?? [])
  const noun = itemNoun(items)
  const who =
    names.length === items.length ? namesList(names) : one ? `A ${noun}` : `${items.length} ${noun}`
  // Baseplates can't be split yet (spec 014, step 5).
  const splits = items.every((item) => item.kind === 'bin')
  const advice =
    fitSmallerMargin === 0
      ? splits
        ? `Split ${one ? 'it' : 'them'} in Design.`
        : `Make ${one ? 'it' : 'them'} smaller in Design.`
      : fitSmallerMargin === items.length
        ? 'Set a smaller margin.'
        : `Set a smaller margin for some, and ${splits ? 'split the rest' : 'make the rest smaller'} in Design.`
  toast.warning(`${who} ${one ? 'wasn’t' : 'weren’t'} exported`, {
    description: `Too large for a plate. ${advice}`,
    ...untilDismissed('not-on-plates')
  })
}

/** A new export is starting, so what the last one left out no longer holds. */
export function dismissNotOnPlates(): void {
  toast.dismiss('not-on-plates')
}

/** Auto-arrange found places, but the engine refused them: a bin was in the way. */
export function notifyArrangeBlocked(): void {
  toast.error('Couldn’t arrange the bins', {
    description: 'Something is in the way. Move it, then try again.',
    id: 'arrange-blocked'
  })
}

/**
 * Arranging a bin's pockets in rows had no room for some of them, and put them loose beside
 * the bin. `names` are their stored names, undefined for one with none; they are named only
 * when every one has a name. `offerRotation` says to allow rotation, for when turning would fit
 * more of them. The advice starts with Undo, since arranging again only takes what is in the bin.
 */
export function notifyPocketsLeftOut(
  names: ReadonlyArray<string | undefined>,
  offerRotation: boolean
): void {
  const one = names.length === 1
  const named = names.every((name) => name !== undefined)
  const who = named ? namesList(names as string[]) : one ? 'A pocket' : `${names.length} pockets`
  const advice = offerRotation
    ? 'Undo, then allow rotation, or make the bin larger or the pockets smaller, and arrange again.'
    : 'Undo, then make the bin larger or the pockets smaller, and arrange again.'
  toast.info(`${who} ${one ? 'doesn’t' : 'don’t'} fit in the rows`, {
    description: `${one ? 'It’s' : 'They’re'} out of the bin, beside it. ${advice}`,
    id: 'pockets-left-out'
  })
}

/**
 * Splitting a bin removed the dividers that lay along a cut, where the pieces' own walls are
 * now (`whole`), or a part of a divider too short to keep beside one (`parts`). Both are the
 * dividers' stored names, undefined for one with none; they are named only when every one in
 * the list has a name.
 */
export function notifyDividersRemoved(
  whole: ReadonlyArray<string | undefined>,
  parts: ReadonlyArray<string | undefined>
): void {
  const list = (names: ReadonlyArray<string | undefined>, a: 'A' | 'a'): string =>
    names.every((name) => name !== undefined)
      ? namesList(names as string[])
      : names.length === 1
        ? `${a} divider`
        : `${names.length} dividers`
  const one = whole.length + parts.length === 1
  const s = parts.length === 1 ? '' : 's'
  const who =
    whole.length === 0
      ? `Part${s} of ${list(parts, 'a')}`
      : parts.length === 0
        ? list(whole, 'A')
        : `${list(whole, 'A')} and part${s} of ${list(parts, 'a')}`
  toast.info(`${who} ${one ? 'was' : 'were'} removed`, {
    description: `There’s no room for ${one ? 'it' : 'them'} beside a cut. To keep ${one ? 'it' : 'them'}, choose Edit > Undo and cut the bin somewhere else.`,
    id: 'dividers-removed'
  })
}

/**
 * Splitting a bin unlocked patterns with copies in more than one piece. Each is given by its
 * name, or for one with none by the name of the pocket it repeats. `onlyPockets`: all that is
 * left of them is separate pockets, not smaller patterns too.
 */
export function notifyPatternsUnlocked(
  patterns: ReadonlyArray<{ name?: string; pocket?: string }>,
  onlyPockets: boolean
): void {
  const one = patterns.length === 1
  // How many go by each name: several can have the same one.
  const counts = new Map<string, number>()
  for (const { name, pocket } of patterns) {
    const label = name?.trim() ? `named ${name.trim()}` : pocket ? `of ${pocket}` : ''
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const names = [...counts].map(([label, count]) =>
    count > 1
      ? `${count} patterns ${label}`
      : label.startsWith('named ')
        ? label.slice('named '.length)
        : `the pattern ${label}`
  )
  const who = !counts.has('')
    ? namesList(names).replace(/^the pattern of /, 'The pattern of ')
    : one
      ? 'A pattern'
      : `${patterns.length} patterns`
  const pockets = onlyPockets ? 'separate pockets' : 'separate pockets and smaller patterns'
  toast.info(`${who} ${one ? 'was' : 'were'} unlocked`, {
    description: `The cuts run through ${one ? 'it' : 'them'}, so the copies are now ${pockets}. To get ${one ? 'it' : 'them'} back, choose Edit > Undo.`,
    id: 'patterns-unlocked'
  })
}

/**
 * Splitting a bin set the depth of pockets that were on Auto, as their parts would have come out
 * at different depths. `names` are the pockets' stored names, undefined for one with none.
 */
export function notifyAutoDepthsKept(names: ReadonlyArray<string | undefined>): void {
  const one = names.length === 1
  const who = one ? `${names[0] ?? 'A pocket'} is` : `${names.length} pockets are`
  toast.info(`${who} no longer on Auto depth`, {
    description: `${one ? 'Its' : 'Their'} parts keep the depth they had, so they line up, and no longer follow the bin’s height. To set them back, select them and turn on Auto next to Depth.`,
    id: 'auto-depths-kept'
  })
}

/**
 * Dividers were kept out of where they were put: a divider goes in a hollow bin. `moved` as
 * for `notifyPocketsRefused`; `anyHollow` whether the layout has a hollow bin to put one in.
 */
export function notifyDividersRefused(moved: boolean, anyHollow: boolean): void {
  toast.error(`${moved ? 'Not moved' : 'Not added'}: a divider goes in a hollow bin`, {
    description: !anyHollow
      ? 'Turn on Hollow for a bin to add dividers to it.'
      : moved
        ? 'Move dividers within their bin, or choose Move to bin to put them in another hollow bin.'
        : 'Start it inside a hollow bin, or select a hollow bin first.',
    id: 'dividers-refused'
  })
}

/**
 * Baseplates went back to where they were: bins on them would have landed on other bins.
 * `names` are the names of the bins on them, undefined for a bin with none.
 */
export function notifyBaseplateMoveRefused(names: ReadonlyArray<string | undefined>): void {
  const what =
    names.length === 1
      ? `${names[0] ?? 'a bin'} would land on another bin`
      : `${names.length} bins would land on other bins`
  toast.error(`Not moved: ${what}`, {
    description: 'Move what is in the way first, or clear Move contents with baseplate.',
    id: 'baseplate-move-refused'
  })
}

/**
 * A paste or a duplicate goes to the right of everything, and there a baseplate or its bins had
 * no room. Only a paste can go elsewhere: a duplicate leaves nothing on the clipboard.
 */
export function notifyNoRoomForBaseplates(how: 'paste' | 'duplicate'): void {
  const paste = how === 'paste'
  toast.error(`${paste ? 'Not added' : 'Not duplicated'}: no room to the right`, {
    description: paste
      ? 'Right-click an empty place on the canvas, then choose Paste here.'
      : 'Move what is furthest right to the left, then duplicate again.',
    id: 'no-room-for-baseplates'
  })
}
