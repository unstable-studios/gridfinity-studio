/**
 * @vitest-environment jsdom
 *
 * Where the hint under the canvas keeps to: between the left panel, or the rail while the
 * outline is hidden, and History's button, or its panel while that is open.
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import {
  BESIDE_HISTORY_KEYS,
  BESIDE_HISTORY_PANEL,
  BESIDE_LEFT_PANEL,
  BESIDE_RAIL,
  EDGE_GAP
} from '@/lib/window-layout'
import HintCard from '../HintCard'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(async () => {
  localStorage.clear()
  useOutlineHidden.setState({ hidden: false, said: '' })
  useUndoRedo.setState({ historyOpen: false })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root.render(<HintCard />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  useOutlineHidden.setState({ hidden: false, said: '' })
  useUndoRedo.setState({ historyOpen: false })
  document.body.replaceChildren()
})

const strip = (): HTMLElement => host.firstElementChild as HTMLElement
const card = (): HTMLElement => host.querySelector('[data-hint-card]')!
/** The strip's edges, and the room kept free beside the card: which side, and how much. */
const place = (): { left: string; right: string; padded: string } => {
  const [first, last] = [strip().firstElementChild, strip().lastElementChild] as HTMLElement[]
  const spacer = first === card() ? last : first
  const side = spacer === card() ? 'neither' : first === card() ? 'right' : 'left'
  return {
    left: strip().style.left,
    right: strip().style.right,
    padded: side === 'neither' ? side : `${side} ${spacer.style.width}`
  }
}
/** A strip from `left` to `right`, with the card padded back to the middle of the window. */
const from = (left: number, right: number): ReturnType<typeof place> => ({
  left: `${left}px`,
  right: `${right}px`,
  padded: `${left > right ? 'right' : 'left'} ${Math.abs(left - right)}px`
})
const set = (hidden: boolean, historyOpen: boolean): Promise<void> =>
  act(async () => {
    useOutlineHidden.setState({ hidden })
    useUndoRedo.setState({ historyOpen })
  })

it('says what the active tool does', () => {
  expect(card().textContent).toContain('Click to select. Drag to move.')
  expect(strip().className, 'it takes no clicks from the canvas').toContain('pointer-events-none')
  expect(strip().style.bottom, 'the gap to the foot of the canvas').toBe(`${EDGE_GAP}px`)
})

it('starts right of the left panel and ends left of the History button', () => {
  expect(place()).toEqual(from(BESIDE_LEFT_PANEL, BESIDE_HISTORY_KEYS))
})

it('starts right of the rail while the outline is hidden', async () => {
  await set(true, false)
  expect(place()).toEqual(from(BESIDE_RAIL, BESIDE_HISTORY_KEYS))
})

it('ends left of the History panel while that is open', async () => {
  await set(false, true)
  expect(place()).toEqual(from(BESIDE_LEFT_PANEL, BESIDE_HISTORY_PANEL))
  await set(true, true)
  expect(place()).toEqual(from(BESIDE_RAIL, BESIDE_HISTORY_PANEL))
})

it('is padded so that it is in the middle of the window while there is room', async () => {
  for (const [hidden, historyOpen] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true]
  ]) {
    await set(hidden, historyOpen)
    const { left, right, padded } = place()
    const [side, width] = padded.split(' ')
    const room = { left: parseInt(left), right: parseInt(right) }
    room[side as 'left' | 'right'] += parseInt(width)
    expect(room.left, `hidden ${hidden}, History ${historyOpen}`).toBe(room.right)
  }
  // Only the spacer gives way. The card is no wider than the strip, where its lines wrap, and
  // takes no share of the squeeze, which would wrap a line that fits.
  const spacer =
    strip().firstElementChild === card() ? strip().lastElementChild! : strip().firstElementChild!
  expect(spacer.className.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'shrink']))
  expect(card().className.split(' ')).toEqual(
    expect.arrayContaining(['shrink-0', 'max-w-[min(24rem,100%)]'])
  )
})
