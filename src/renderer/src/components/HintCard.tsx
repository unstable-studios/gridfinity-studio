import { useLayoutEffect, useRef } from 'react'
import { useAppMode } from '@/hooks/useAppMode'
import { useWorkingOnBaseplates } from '@/hooks/useBaseplateWork'
import { useHintHeight } from '@/hooks/useHintHeight'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { getHint } from '@/lib/hints'
import {
  BESIDE_HISTORY_KEYS,
  BESIDE_HISTORY_PANEL,
  BESIDE_LEFT_PANEL,
  BESIDE_RAIL,
  EDGE_GAP
} from '@/lib/window-layout'

/**
 * The hint at the foot of the canvas, in the middle of the window when there is room.
 *
 * It keeps to the strip between what stands at either side of it there, and its lines wrap
 * before it leaves the strip (`lib/window-layout.ts` has where each side is). At the left that
 * is the left panel, or, while the outline is hidden, the tool rail under the folded card. At
 * the right it is the History button with the undo and redo keys under it, or the History panel
 * while that is open. The strip is not centered on the window, so the room beside the card is
 * padded on the shorter side, with a spacer. Only the spacer shrinks. The card is as wide as its
 * lines ask for, or as the strip when that is narrower, and never a fraction less: a card that
 * took even a share of a pixel of the squeeze wrapped a line that fit.
 *
 * While History is closed it is three lines at most in the font it was measured in,
 * `HINT_TALLEST`, and Properties keeps that room under it. How many lines it takes goes by the
 * font, though, and with History open in a window 800 wide the strip is 260px, where a long
 * hint, the Divider tool's, takes more. So the card says how tall it is drawn
 * (`useHintHeight`), and Properties ends above that when it is the taller (`propertiesMaxHeight`).
 */

export default function HintCard(): React.JSX.Element {
  const { mode, activeTool } = useAppMode()
  const baseplates = useWorkingOnBaseplates()
  const outlineHidden = useOutlineHidden((s) => s.hidden)
  const historyOpen = useUndoRedo((s) => s.historyOpen)
  const hint = getHint(mode, activeTool, baseplates)
  const left = outlineHidden ? BESIDE_RAIL : BESIDE_LEFT_PANEL
  const right = historyOpen ? BESIDE_HISTORY_PANEL : BESIDE_HISTORY_KEYS
  const spacer = <div className="min-w-0 shrink" style={{ width: Math.abs(left - right) }} />

  // How tall the card is drawn, for Properties, which ends above it.
  const cardRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card) return
    const measure = (): void => useHintHeight.setState({ height: card.offsetHeight })
    measure()
    // jsdom has none.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(card)
    return () => {
      observer?.disconnect()
      useHintHeight.setState({ height: 0 })
    }
  }, [])

  return (
    <div
      className="pointer-events-none absolute flex justify-center"
      style={{ left, right, bottom: EDGE_GAP }}
    >
      {/* The strip reaches further from the window's middle on the side with less beside it. */}
      {left < right && spacer}
      <div
        ref={cardRef}
        data-hint-card=""
        className="max-w-[min(24rem,100%)] shrink-0 rounded-lg border border-zinc-200/60 bg-white/70 px-3 py-2 text-xs backdrop-blur dark:border-zinc-700/60 dark:bg-zinc-900/70"
      >
        <p className="text-zinc-700 dark:text-zinc-300">{hint.text}</p>
        {hint.shortcuts && hint.shortcuts.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-zinc-500 dark:text-zinc-500">
            {hint.shortcuts.map(({ keys, does }) => (
              <span key={keys}>
                <span className="font-medium text-zinc-600 dark:text-zinc-400">{keys}</span> {does}
              </span>
            ))}
          </div>
        )}
      </div>
      {left > right && spacer}
    </div>
  )
}
