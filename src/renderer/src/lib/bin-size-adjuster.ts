/**
 * Adjusting the width, depth or height of one bin or several from the properties' fields.
 *
 * The engine has no resize of a bin that is only shown: each step is a real change, and it
 * can do more than resize. A bin with no room to grow where it stands goes somewhere it fits,
 * a divider that no longer fits is cut or removed, and a pocket the bin no longer covers leaves
 * it. None of that is undone by resizing the bin back. So every step starts from the layout as
 * it was when the adjustment began: that layout is put back, and the bins are resized from
 * there to the size wanted. What a step gives depends only on where the adjustment began and
 * the size wanted, not on the steps before it, and the size it began with gives the layout it
 * began with.
 *
 * A size there is no room for is not taken. The bin takes the nearest size to it that does
 * fit, looking from the size wanted back toward the one it began with, and a notice says
 * there is not enough room. So a bin dragged wider stops at the widest it has room for.
 *
 * The history is held from the first step until the adjustment ends, so the whole of it is one
 * undo step, and none when it ends where it began.
 */
import type { NumericChange } from '@/components/ui/numeric-input'
import { isBinGroup, LAYOUT_CHANGE_EVENTS } from '@/layout-engine'
import type { LayoutEngine, LayoutSnapshot } from '@/layout-engine'
import { limitBinUnits, type BinSizeKey } from '../../../shared/bin-limits'
import { changeBin } from './bin-update'
import { holdHistory } from './history-hold'
import {
  dismissBinMoved,
  dismissResizeBlocked,
  notifyBinMoved,
  notifyResizeBlocked
} from './project-notices'
import { editedValue } from './selection-fields'

export interface BinSizeAdjuster {
  /**
   * A step of size `key` on the bins `ids`, on a grid of `baseUnit` mm. A typed number of
   * units is given to each of them; a step moves each by as much as it moves the first, from
   * the size each had when the adjustment began, so a bin held at a limit does not make the
   * others move again on every step. A step that asks for the sizes the last one did changes
   * nothing.
   */
  adjust(
    ids: readonly string[],
    key: BinSizeKey,
    value: number,
    how: NumericChange,
    baseUnit: number
  ): void
  /** The adjustment has ended: the history records it, if anything is different. */
  end(): void
}

interface Open {
  ids: readonly string[]
  key: BinSizeKey
  /** The layout when the adjustment began, as text: each step reads its own copy. */
  start: string
  /** The size each bin began with, in units. */
  units: Map<string, number>
  /** The size the last step asked for, for each bin in turn. */
  wanted: number[]
  /** Whether the last step left the layout other than it began. */
  changed: boolean
  /** The notices its steps have put up, for the step that no longer gives one to take down. */
  said: { moved: boolean; blocked: boolean }
  /** Lets the history go, and stops listening for changes. */
  close: () => void
}

/**
 * Put a layout back as it was, as an undo does, and nothing recorded for it by itself. What is
 * selected stays selected, in the group that was entered.
 */
function putBack(engine: LayoutEngine, layout: LayoutSnapshot): void {
  const selected = engine.getSelectedIds()
  const entered = engine.getEnteredItemGroup()
  engine.loadSnapshot(layout)
  if (entered !== null && selected.length > 0) engine.stepIn(selected[0])
  engine.select(selected)
}

/**
 * An adjuster for `engine`. One adjustment is open at a time. A step of another size, or on
 * other bins, ends the open one first, so each starts from the layout the one before left. So
 * does a step that finds the layout changed by something else since the last one: putting the
 * start back would take that change away.
 */
export function binSizeAdjuster(engine: LayoutEngine): BinSizeAdjuster {
  let open: Open | null = null
  // A step's own changes are reported before it returns. Any other change while an adjustment
  // is open is something else's.
  let stepping = false
  let changedOutside = false

  const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((id, i) => id === b[i])

  const end = (): void => {
    const was = open
    open = null
    was?.close()
  }

  const begin = (ids: readonly string[], key: BinSizeKey): Open => {
    const units = new Map<string, number>()
    for (const id of ids) {
      const bin = engine.getGroup(id)
      if (bin && isBinGroup(bin)) units.set(id, bin.metadata[key])
    }
    changedOutside = false
    const stops = LAYOUT_CHANGE_EVENTS.map((event) =>
      engine.on(event, () => {
        if (!stepping) changedOutside = true
      })
    )
    const letHistoryGo = holdHistory()
    return {
      ids: [...ids],
      key,
      start: JSON.stringify(engine.toSnapshot()),
      units,
      wanted: [...units.values()],
      changed: false,
      said: { moved: false, blocked: false },
      close: () => {
        for (const stop of stops) stop()
        letHistoryGo()
      }
    }
  }

  return {
    adjust(ids, key, value, how, baseUnit) {
      if (open && (open.key !== key || !sameIds(open.ids, ids) || changedOutside)) end()
      const now = (open ??= begin(ids, key))
      const { units, start } = now
      const first = units.get(ids[0]) ?? 1
      const wanted = [...units.values()].map((own) =>
        limitBinUnits(key, Math.max(1, Math.round(editedValue(how, value, own, first))), own)
      )
      // The field calls for every move of the pointer, as when the first of several bins is
      // held at a limit while the others can still go on.
      if (wanted.every((size, i) => size === now.wanted[i])) return
      now.wanted = wanted

      const restore = now.changed
      // What the step came to: whether anything is other than it began, the last bin that
      // moved to find room, and the bin in the way of the last size there was no room for.
      const gave = { changed: false, moved: null as string | null, blocker: null as string | null }
      stepping = true
      try {
        engine.batch(() => {
          // The first step finds the layout as the adjustment began with it.
          if (restore) putBack(engine, JSON.parse(start) as LayoutSnapshot)
          ;[...units].forEach(([id, own], i) => {
            // The size wanted, or the nearest to it there is room for. A size that is refused
            // changes nothing, so the next is tried from the same layout.
            const toward = Math.sign(own - wanted[i])
            for (let size = wanted[i]; size !== own; size += toward) {
              const change = changeBin(engine, id, { [key]: size }, baseUnit)
              if (change.kind === 'refused') {
                gave.blocker = change.blocker
                continue
              }
              if (change.kind === 'moved') gave.moved = change.bin
              gave.changed ||= change.kind !== 'same'
              break
            }
          })
        })
      } finally {
        stepping = false
      }
      now.changed = gave.changed

      // What this step gave is said. What an earlier step said and this one no longer gives is
      // taken down: the layout it was about is gone.
      if (gave.moved !== null) notifyBinMoved(gave.moved)
      else if (now.said.moved) dismissBinMoved()
      if (gave.blocker !== null) notifyResizeBlocked(gave.blocker)
      else if (now.said.blocked) dismissResizeBlocked()
      now.said = { moved: gave.moved !== null, blocked: gave.blocker !== null }
    },
    end
  }
}
