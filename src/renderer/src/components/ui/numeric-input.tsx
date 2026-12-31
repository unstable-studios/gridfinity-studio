import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { flushSync } from 'react-dom'
import type { DisplayUnit } from '../../../../shared/types/units'
import { formatDimension, parseDimension, unitLabel } from '../../../../shared/types/units'
import { addPendingCommit, flushPendingCommits } from '@/lib/pending-commits'

/** How a value came in: typed and entered, or stepped by a scrub, the wheel or an arrow key. */
export type NumericChange = 'typed' | 'stepped'

export interface NumericInputProps {
  value: number
  onChange: (value: number, how: NumericChange) => void
  /**
   * Called when an adjustment is finished: a typed value is entered, a scrub
   * is released, or the wheel and arrow keys have been still for a moment. With
   * text typed after a step, it waits until that is entered or given up.
   * `onChange` fires for every step along the way.
   */
  onCommit?: () => void
  min?: number
  max?: number
  step?: number
  fineStep?: number
  coarseStep?: number
  suffix?: string
  precision?: number
  label?: string
  /** The field's name for assistive tech, when `label` alone does not say what it is. */
  ariaLabel?: string
  /** The id of a note that says why the field can't be used, or what it does. */
  describedBy?: string
  /** When set, value is treated as mm internally and displayed in this unit. */
  displayUnit?: DisplayUnit
  /**
   * The field stands for several items whose values differ: it shows "Mixed" instead of
   * `value`, and a typed value is sent even when it equals `value`.
   */
  mixed?: boolean
  /** Shown, but it can't be typed in, scrubbed or stepped. */
  disabled?: boolean
  /** Whether the wheel steps the value. False in a list that scrolls. */
  wheelSteps?: boolean
  /**
   * The value takes the room the label leaves, for a field on a row of its own. Without it the
   * value is as wide as in a row of two.
   */
  fill?: boolean
  /**
   * Called when the field takes text that was typed, with that text as it was typed, for a row
   * that needs to know whether the field holds it unchanged: the field may have rounded it, kept
   * it within the limits, or dropped it for being no number. `onChange` has been called by then,
   * if the value changed.
   */
  onTyped?: (text: string) => void
  /**
   * For a field of a row that Enter sends, such as the size to add a bin with. Enter in the
   * field calls this, once the field holds what was typed and has closed with the keyboard on
   * it; so does Enter on the closed field, which otherwise opens it. A digit typed on the closed
   * field opens it with that digit, so a number can be typed straight after Tab.
   */
  onEnter?: () => void
}

/** How long the wheel or arrow keys stay quiet before a burst counts as finished. */
const STEP_COMMIT_DELAY_MS = 400

function clamp(v: number, min: number | undefined, max: number | undefined): number {
  if (min !== undefined && v < min) return min
  if (max !== undefined && v > max) return max
  return v
}

function roundTo(v: number, precision: number): number {
  const factor = 10 ** precision
  return Math.round(v * factor) / factor
}

function getStep(
  e: { shiftKey: boolean; ctrlKey?: boolean; metaKey?: boolean },
  step: number,
  fineStep: number,
  coarseStep: number
): number {
  if (e.shiftKey) return fineStep
  if (e.ctrlKey || e.metaKey) return coarseStep
  return step
}

export function NumericInput({
  value,
  onChange,
  onCommit,
  min,
  max,
  step = 1,
  fineStep: fineStepProp,
  coarseStep: coarseStepProp,
  suffix: suffixProp,
  precision: precisionProp = 1,
  label,
  ariaLabel,
  describedBy,
  displayUnit,
  mixed = false,
  disabled = false,
  wheelSteps = true,
  fill = false,
  onTyped,
  onEnter
}: NumericInputProps): React.JSX.Element {
  const fineStep = fineStepProp ?? step / 10
  const coarseStep = coarseStepProp ?? step * 10

  // When displayUnit is set, override suffix and precision
  const suffix = displayUnit ? unitLabel(displayUnit) : suffixProp
  const precision = displayUnit && displayUnit === 'in' ? 3 : precisionProp

  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  // Enter or Escape ends the edit from the keyboard: the field keeps the keyboard.
  const keepFocus = useRef(false)
  // The field was opened by a digit typed on it, which is its text so far.
  const openedByTyping = useRef(false)
  // Set while there is typed text that has not been applied yet. A step applies it. Other text
  // is never applied: it is rounded, and the value can have changed since.
  const typed = useRef(false)
  const dragRef = useRef<{
    startX: number
    startValue: number
    shiftKey: boolean
    ctrlKey: boolean
    metaKey: boolean
  } | null>(null)

  // Wheel and arrow steps come in bursts; the burst is finished once it has
  // been quiet for a moment.
  const onCommitRef = useRef(onCommit)
  useEffect(() => {
    onCommitRef.current = onCommit
  })
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const withdrawPendingRef = useRef<(() => void) | null>(null)
  // Where a burst of wheel steps on mixed values has got to. The value shown is the first
  // item's, which may be held at a limit while the others still move.
  const mixedStepRef = useRef<number | null>(null)
  const commitNow = useCallback(() => {
    mixedStepRef.current = null
    if (commitTimerRef.current) {
      clearTimeout(commitTimerRef.current)
      commitTimerRef.current = null
    }
    onCommitRef.current?.()
    // Last, so there is no moment when the change is neither waiting nor recorded.
    withdrawPendingRef.current?.()
    withdrawPendingRef.current = null
  }, [])
  // Undo, redo and saving finish a waiting adjustment first, so it is in the history they act
  // on and in the file. Text typed since the last step is part of it, and is applied with it.
  const commitEditRef = useRef(commitNow)
  const commitLater = useCallback(() => {
    withdrawPendingRef.current ??= addPendingCommit(() =>
      typed.current ? commitEditRef.current() : commitNow()
    )
  }, [commitNow])
  // A burst in another field that is still open is finished before this field's first step,
  // so the two are two undo steps, each named for what it did.
  const finishOthers = useCallback(() => {
    if (!withdrawPendingRef.current) flushPendingCommits()
  }, [])
  const commitSoon = useCallback(() => {
    if (commitTimerRef.current) clearTimeout(commitTimerRef.current)
    commitTimerRef.current = setTimeout(commitNow, STEP_COMMIT_DELAY_MS)
    commitLater()
  }, [commitNow, commitLater])
  useEffect(
    () => () => {
      // Finish an adjustment that is still open if the field goes away first.
      if (withdrawPendingRef.current || dragRef.current) {
        dragRef.current = null
        commitNow()
      }
    },
    [commitNow]
  )

  const apply = useCallback(
    (next: number, how: NumericChange = 'stepped') => {
      // A step for several items that differ moves each from its own value, so each is kept
      // within the limits by the caller: one at the minimum doesn't stop the others.
      const clamped =
        mixed && how === 'stepped'
          ? roundTo(next, precision)
          : clamp(roundTo(next, precision), min, max)
      // A typed value for several items sets each of them, even when it is the value shown.
      if (clamped !== value || (mixed && how === 'typed')) onChange(clamped, how)
    },
    [onChange, min, max, precision, value, mixed]
  )

  // ── Drag-to-scrub on the label area ──────────────────────────

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (editing || disabled) return
      e.preventDefault()
      // As for a burst of steps: another field's open adjustment ends here.
      flushPendingCommits()
      ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
      dragRef.current = {
        startX: e.clientX,
        startValue: value,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey
      }
    },
    [value, editing, disabled]
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const dx = e.clientX - d.startX
      const s = getStep(
        { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey },
        step,
        fineStep,
        coarseStep
      )
      const delta = Math.round(dx / 4) * s
      apply(d.startValue + delta)
      commitLater()
    },
    [step, fineStep, coarseStep, apply, commitLater]
  )

  const onPointerUp = useCallback(() => {
    if (!dragRef.current) return
    dragRef.current = null
    commitNow()
  }, [commitNow])

  // ── Click to edit ────────────────────────────────────────────

  // A small negative rounds to "-0.0"; show it as zero.
  const displayValue = mixed
    ? 'Mixed'
    : (displayUnit ? formatDimension(value, displayUnit) : value.toFixed(precision)).replace(
        /^-(0(?:\.0+)?)$/,
        '$1'
      )

  const startEditing = useCallback(() => {
    // Several different values: start empty, for one value that all of them take.
    setEditText(mixed ? '' : displayValue)
    typed.current = false
    setEditing(true)
  }, [displayValue, mixed])

  useEffect(() => {
    if (editing) {
      const input = inputRef.current
      input?.focus()
      if (openedByTyping.current) {
        // The next digit goes after the one that opened it.
        openedByTyping.current = false
        input?.setSelectionRange(input.value.length, input.value.length)
      } else {
        input?.select()
      }
    } else if (keepFocus.current) {
      keepFocus.current = false
      buttonRef.current?.focus()
    }
  }, [editing])

  const commitEdit = useCallback(() => {
    const entered = typed.current
    typed.current = false
    setEditing(false)
    const parsed = displayUnit ? parseDimension(editText, displayUnit) : parseFloat(editText)
    if (entered && Number.isFinite(parsed)) {
      finishOthers()
      apply(parsed, 'typed')
    }
    if (entered) onTyped?.(editText)
    commitNow()
  }, [editText, apply, displayUnit, commitNow, finishOthers, onTyped])
  useLayoutEffect(() => {
    commitEditRef.current = commitEdit
  })

  // ── Steps while the field is open ────────────────────────────

  /**
   * Step the open field, which then shows the new value: from the text while something is typed,
   * or else from the value, which can have changed since. False with no number to step from.
   */
  const stepText = useCallback(
    (direction: number, s: number): boolean => {
      const from = typed.current || mixed ? parseFloat(editText) : value
      if (!Number.isFinite(from)) return false
      const next = clamp(roundTo(from + direction * s, precision), min, max)
      setEditText(next.toFixed(precision))
      typed.current = false
      // A step from typed text is a value typed: every item takes it.
      finishOthers()
      apply(next, 'typed')
      commitSoon()
      return true
    },
    [editText, value, mixed, min, max, precision, apply, commitSoon, finishOthers]
  )

  // ── Wheel ────────────────────────────────────────────────────

  const stepByWheel = useCallback(
    (e: WheelEvent) => {
      const s = getStep(e, step, fineStep, coarseStep)
      const direction = e.deltaY < 0 ? 1 : -1
      // Values that differ leave the text empty: each is stepped, open or not.
      if (editing && stepText(direction, s)) return
      const from = mixed ? (mixedStepRef.current ?? value) : value
      // Not mixed any more: the next step starts from the shared value again.
      mixedStepRef.current = mixed ? from + direction * s : null
      apply(from + direction * s)
      commitSoon()
    },
    [step, fineStep, coarseStep, value, mixed, editing, stepText, apply, commitSoon]
  )
  const stepByWheelRef = useRef(stepByWheel)
  useLayoutEffect(() => {
    stepByWheelRef.current = stepByWheel
  })

  // React attaches wheel listeners as passive, which cannot preventDefault,
  // so the panel behind would scroll with every step. Listen natively.
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = rootRef.current
    // Left to the panel or list behind, which scrolls.
    if (!root || disabled || !wheelSteps) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      // Finishing another field can apply a value typed there. It is drawn first, so the step
      // starts from it: some fields write back every value they were drawn with. So is the step,
      // for the next one, which can come before React would draw it.
      flushSync(finishOthers)
      flushSync(() => stepByWheelRef.current(e))
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
  }, [disabled, wheelSteps, finishOthers])

  // ── Arrow keys ───────────────────────────────────────────────

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        // The field's button takes the keyboard at once; without this the same Enter would
        // press it and start the edit again.
        e.preventDefault()
        keepFocus.current = true
        commitEdit()
        // Held down, the key repeats. One press sends the row once.
        if (!e.repeat) onEnter?.()
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        keepFocus.current = true
        typed.current = false
        setEditing(false)
        // A step from before the text was typed stays.
        if (withdrawPendingRef.current) commitNow()
        return
      }
      if (!editing) return
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        stepText(e.key === 'ArrowUp' ? 1 : -1, getStep(e, step, fineStep, coarseStep))
      }
    },
    [editing, step, fineStep, coarseStep, stepText, commitEdit, commitNow, onEnter]
  )

  // ── Keys on the closed field of a row that Enter sends ───────

  const onClosedKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.nativeEvent.isComposing) return
      if (e.key === 'Enter') {
        // Not the click that Enter is on a button, which would open the field.
        e.preventDefault()
        // Held down, the key repeats. One press sends the row once.
        if (!e.repeat) onEnter?.()
        return
      }
      if (/^[0-9.-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        openedByTyping.current = true
        typed.current = true
        setEditText(e.key)
        setEditing(true)
      }
    },
    [onEnter]
  )

  const width = fill ? 'w-full' : 'w-20 max-w-full'
  return (
    <div
      ref={rootRef}
      // Calls off a drag on the canvas before a step: see `callOffDragOnCommand`.
      data-wheel-steps={wheelSteps && !disabled ? '' : undefined}
      className="flex min-w-0 items-center gap-1 text-xs"
    >
      {/* Label / drag area */}
      {label && (
        <span
          className={`text-zinc-500 select-none shrink-0 ${disabled ? '' : 'cursor-ew-resize'}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onLostPointerCapture={onPointerUp}
        >
          {label}
        </span>
      )}

      {/* Value area — drag the label to scrub, scroll the input to step,
          click to edit, arrow keys + Shift/Cmd for fine/coarse step. No
          discrete spinner buttons by design. */}
      <div className={`relative flex min-w-0 items-center ${fill ? 'flex-1' : ''}`}>
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            // Lets a dialog tell a number being typed from its other fields: see Preferences.
            data-numeric-edit
            aria-label={ariaLabel}
            aria-describedby={describedBy}
            className={`${width} bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200 font-mono text-xs text-right rounded px-1.5 py-0.5 outline-none ring-1 ring-blue-500`}
            value={editText}
            onChange={(e) => {
              typed.current = true
              // A step just before is recorded with the text, however long the typing takes.
              if (commitTimerRef.current) clearTimeout(commitTimerRef.current)
              commitTimerRef.current = null
              setEditText(e.target.value)
            }}
            onBlur={commitEdit}
            onKeyDown={onKeyDown}
          />
        ) : (
          <button
            ref={buttonRef}
            type="button"
            // Keeps Delete and Backspace from the canvas: see `onValueField`.
            data-numeric-field
            // The name replaces the button's text, so it carries the value too: "Width, 20.0mm".
            aria-label={ariaLabel && `${ariaLabel}, ${displayValue}${mixed ? '' : (suffix ?? '')}`}
            aria-describedby={describedBy}
            disabled={disabled}
            className={`${width} bg-zinc-200/60 text-zinc-700 dark:bg-zinc-800/50 dark:text-zinc-300 font-mono text-xs text-right rounded px-1.5 py-0.5 hover:bg-zinc-300/60 dark:hover:bg-zinc-700/60 transition cursor-text disabled:cursor-default disabled:hover:bg-zinc-200/60 dark:disabled:hover:bg-zinc-800/50`}
            onClick={startEditing}
            onKeyDown={onEnter ? onClosedKeyDown : undefined}
          >
            {displayValue}
            {suffix && !mixed && <span className="text-zinc-500 ml-0.5">{suffix}</span>}
          </button>
        )}
      </div>
    </div>
  )
}
