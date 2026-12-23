/**
 * Notices for project file operations. Called from the project store, so the
 * outcome of a save, open or export is always shown, whichever control
 * started it. Rendered by the <Toaster /> in App.
 */
import { toast } from '@unstable-studios/ui'
import type { FailureReason } from '../../../shared/types/results'
import { describeFileError } from './file-errors'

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
        ? `Something in it isn’t valid. Undo your last change, then save again.${firstProblem(detail)}`
        : describeFileError(detail),
    ...untilDismissed('save-failed')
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

/** `what` is a file name, or a count and folder such as "3 files to Parts". */
export function notifyExported(what: string): void {
  toast.success(`Exported ${what}`)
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

/** A bin was moved so its new size would fit. `bin` is its name, or "The bin". */
export function notifyBinMoved(bin: string): void {
  toast.info(`${bin} moved to make room`, { id: 'bin-moved' })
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

/** Bins with dividers and bins with pockets can't be joined: `divided` and `pocketed` name one of each. */
export function notifyJoinMixed(divided: string, pocketed: string): void {
  toast.error('Couldn’t join the bins', {
    description: `${divided} has dividers and ${pocketed} has pockets. Remove one or the other, then join again.`,
    id: 'join-mixed'
  })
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
 * where they were. `names` are their names, undefined for a bin with none.
 */
export function notifyBinsLeftOut(
  names: ReadonlyArray<string | undefined>,
  into: 'bed' | 'drawer',
  rotationAllowed: boolean
): void {
  const one = names.length === 1
  const named = names.every((name) => name !== undefined)
  const who = named ? namesList(names as string[]) : one ? 'A bin' : `${names.length} bins`
  const place = into === 'bed' ? 'on the print bed' : 'in the drawer'
  const them = one ? 'it' : 'them'
  const advice =
    into === 'drawer'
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
