import * as React from 'react'

import { cn } from '@/lib/utils'

/** What the wheel turned by, in pixels. A mouse reports pixels; lines and pages are converted. */
function wheelPixels(delta: number, mode: number, page: number): number {
  if (mode === WheelEvent.DOM_DELTA_LINE) return delta * 16
  return mode === WheelEvent.DOM_DELTA_PAGE ? delta * page : delta
}

/**
 * The nearest element around `input` that has more than it shows up and down (`y`) or sideways
 * (`x`), and scrolls that way to show it.
 */
function scrollerAround(input: Element, axis: 'x' | 'y'): Element | null {
  for (let at = input.parentElement; at; at = at.parentElement) {
    const style = getComputedStyle(at)
    const overflow = axis === 'y' ? style.overflowY : style.overflowX
    const hidden =
      axis === 'y' ? at.scrollHeight > at.clientHeight : at.scrollWidth > at.clientWidth
    if (hidden && /auto|scroll|overlay/.test(overflow)) return at
  }
  return document.scrollingElement
}

/**
 * Keep the wheel from changing a number input. The browser steps one that has the keyboard when
 * the wheel turns over it, and scrolls nothing. Here the wheel scrolls what the input is in, as
 * it does over the rest of it, and the number stays. Over an input without the keyboard the
 * browser scrolls already, and is left to. Returns the undo.
 */
function leaveNumberToWheel(input: HTMLInputElement): () => void {
  const onWheel = (e: WheelEvent): void => {
    // One that can't be prevented scrolls already, as in the middle of a scroll under way.
    if (document.activeElement !== input || !e.cancelable) return
    e.preventDefault()
    const down = e.deltaY === 0 ? null : scrollerAround(input, 'y')
    if (down) down.scrollTop += wheelPixels(e.deltaY, e.deltaMode, down.clientHeight)
    const across = e.deltaX === 0 ? null : scrollerAround(input, 'x')
    if (across) across.scrollLeft += wheelPixels(e.deltaX, e.deltaMode, across.clientWidth)
  }
  // Not passive, or the step could not be prevented.
  input.addEventListener('wheel', onWheel, { passive: false })
  return () => input.removeEventListener('wheel', onWheel)
}

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => {
    const own = React.useRef<HTMLInputElement | null>(null)
    const setRefs = React.useCallback(
      (node: HTMLInputElement | null) => {
        own.current = node
        if (typeof ref === 'function') ref(node)
        else if (ref) ref.current = node
      },
      [ref]
    )
    // A number is typed, or stepped with the arrow keys: never by the wheel.
    React.useEffect(
      () => (type === 'number' && own.current ? leaveNumberToWheel(own.current) : undefined),
      [type]
    )
    return (
      <input
        ref={setRefs}
        type={type}
        data-slot="input"
        className={cn(
          'w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-800 shadow-xs outline-none transition focus:border-zinc-500 focus:ring-1 focus:ring-zinc-500/30 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:focus:border-zinc-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [appearance:textfield]',
          className
        )}
        {...props}
      />
    )
  }
)
Input.displayName = 'Input'

export { Input }
