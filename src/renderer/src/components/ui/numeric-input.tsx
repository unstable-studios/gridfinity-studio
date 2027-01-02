import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import type { DisplayUnit } from '../../../../shared/types/units'
import { formatDimension, parseDimension, unitLabel } from '../../../../shared/types/units'
import { canBeCommand } from '@/lib/canvas-keys'
import { addPendingCommit, flushPendingCommits } from '@/lib/pending-commits'

/**
 * How a value came in. `typed`: entered, or stepped with an arrow key in the open field, which
 * goes on from what it holds. `stepped`: dragged to, on the value or its label.
 */
export type NumericChange = 'typed' | 'stepped'

export interface NumericInputProps {
  value: number
  onChange: (value: number, how: NumericChange) => void
  /**
   * Called when an adjustment is finished: a typed value is entered, a drag is let go, or the
   * arrow keys have been still for a moment. With text typed after a step, it waits until that
   * is entered or given up. `onChange` fires for every step along the way.
   *
   * A drag given up with Esc is finished too: `onChange` gets the value the drag began at
   * first, as a step, so the adjustment ends where it began. Record what differs from the start
   * and that is nothing.
   *
   * A drag ends before the pointer is let go when a key gives a command, the window loses the
   * keyboard or is hidden, or the pointer turns out to be up already: as if let go there.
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
  /**
   * The field holds no value yet, as one that may be left empty: it shows none, opens with no
   * text, and reads as "empty" to assistive tech. `value` is then only where a drag or an arrow
   * key starts from, and a typed value is sent even when it equals `value`.
   */
  empty?: boolean
  /**
   * For a field that may be left empty: called when it is entered with its text deleted. Without
   * it, a field entered with no text keeps its value.
   */
  onClear?: () => void
  /** Shown, but it can't be typed in, dragged or stepped. */
  disabled?: boolean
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

/** How long the arrow keys stay quiet before a burst counts as finished. */
const STEP_COMMIT_DELAY_MS = 400

/** How far sideways a press on the value goes, in pixels, before it is a drag and not a click. */
const DRAG_START_PX = 3

/** How far a drag goes, in pixels, for each step. */
const DRAG_STEP_PX = 4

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
  empty = false,
  onClear,
  disabled = false,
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
  // A press on the label or on the value, from pointer down until it is let go.
  const dragRef = useRef<{
    /** The pointer that pressed. Another one, such as a second finger, is not part of it. */
    pointerId: number
    startX: number
    startY: number
    /** How far sideways it goes before it is a drag. */
    slack: number
    /** The value when it became a drag, or null while it is only a press. */
    startValue: number | null
    /** The field held no value when it became a drag: given up, it holds none again. */
    startEmpty: boolean
    /**
     * The value the drag last asked for, or null before it has asked for any. It is not always
     * the value shown: what the field is for can hold a value short of the one asked for.
     */
    asked: number | null
    /** Given up with Esc: nothing more changes until it is let go. */
    givenUp: boolean
    /** Lets go of the pointer, and stops listening to the keys and the window. */
    letGo: () => void
  } | null>(null)
  // Whether the last press moved: as a drag, or `slack` pixels any other way. The click that
  // ends one opens nothing.
  const movedRef = useRef(false)

  // Arrow steps come in bursts; the burst is finished once it has been quiet for a moment.
  const onCommitRef = useRef(onCommit)
  useEffect(() => {
    onCommitRef.current = onCommit
  })
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const withdrawPendingRef = useRef<(() => void) | null>(null)
  const commitNow = useCallback(() => {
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
  /** End the press under way, if there is one, and return it. */
  const endPress = useCallback(() => {
    const press = dragRef.current
    dragRef.current = null
    press?.letGo()
    return press
  }, [])
  useEffect(
    () => () => {
      // Finish an adjustment that is still open if the field goes away first. A drag is one.
      endPress()
      if (withdrawPendingRef.current) commitNow()
    },
    [commitNow, endPress]
  )

  /**
   * Ask for `next`, rounded and within the limits, unless it is what was `asked` for last: the
   * value shown, or in a drag the one its last step asked for. Returns what it came to.
   */
  const apply = useCallback(
    (next: number, how: NumericChange = 'stepped', asked: number = value): number => {
      // A step for several items that differ moves each from its own value, so each is kept
      // within the limits by the caller: one at the minimum doesn't stop the others.
      const clamped =
        mixed && how === 'stepped'
          ? roundTo(next, precision)
          : clamp(roundTo(next, precision), min, max)
      // A typed value for several items sets each of them, even when it is the value shown. One
      // typed into an empty field is the field's first, whatever `value` stood in for it.
      if (clamped !== asked || ((mixed || empty) && how === 'typed')) onChange(clamped, how)
      return clamped
    },
    [onChange, min, max, precision, value, mixed, empty]
  )

  /**
   * Give the field the value a drag began with: the value itself, not rounded or brought within
   * the limits as a step is. Of several values the first can be back already, held at a limit,
   * while the others are not. `asked` is as for `apply`. A field that held no value when the
   * drag began holds none again (`wasEmpty`): `start` was only where the drag started from.
   */
  const putBack = useCallback(
    (start: number, asked: number = value, wasEmpty = false): number => {
      if (wasEmpty) {
        if (!empty) onClear?.()
      } else if (mixed || asked !== start) onChange(start, 'stepped')
      return start
    },
    [onChange, onClear, value, mixed, empty]
  )

  // ── Drag on the label or the value ───────────────────────────

  // Set below, once the field knows its value: what a key does during a drag.
  const onDragKeyRef = useRef<(e: KeyboardEvent) => void>(() => {})

  /**
   * End the press under way as the pointer does when it is let go: what a drag has come to is
   * the value, and the adjustment is finished. Also where a press ends that never will be let
   * go here, so that it does not go on listening.
   */
  const release = useCallback(() => {
    const press = endPress()
    // Given up, it has ended already. Never a drag, it is a click, which changes nothing.
    if (press && press.startValue !== null && !press.givenUp) commitNow()
  }, [commitNow, endPress])

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      // Another pointer, such as a second finger, is not part of the press.
      if (dragRef.current?.pointerId === e.pointerId) release()
    },
    [release]
  )

  /**
   * A press with the main button, which is a drag once it has gone `slack` pixels sideways. False
   * when the field takes none: it is open or turned off, or another pointer is pressing it.
   */
  const startPress = useCallback(
    (e: React.PointerEvent<HTMLElement>, slack: number): boolean => {
      if (editing || disabled || e.button !== 0) return false
      // A second finger leaves the drag to the first. The same pointer pressing again was never
      // let go here, as when it went away, and that press ends first.
      if (dragRef.current && dragRef.current.pointerId !== e.pointerId) return false
      release()
      // As for a burst of steps: another field's open adjustment ends here.
      flushPendingCommits()
      const target = e.currentTarget
      const { pointerId } = e
      target.setPointerCapture(pointerId)
      // Heard before anything else hears the key: Esc gives up the drag and does nothing more,
      // and a key that gives a command finds the drag ended.
      const onKey = (key: KeyboardEvent): void => onDragKeyRef.current(key)
      // The pointer can come up where the window does not hear it. Then the press is over.
      const onHidden = (): void => {
        if (document.visibilityState === 'hidden') release()
      }
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('blur', release)
      document.addEventListener('visibilitychange', onHidden)
      movedRef.current = false
      dragRef.current = {
        pointerId,
        startX: e.clientX,
        startY: e.clientY,
        slack,
        startValue: null,
        startEmpty: false,
        asked: null,
        givenUp: false,
        letGo: () => {
          window.removeEventListener('keydown', onKey, true)
          window.removeEventListener('blur', release)
          document.removeEventListener('visibilitychange', onHidden)
          if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
        }
      }
      return true
    },
    [editing, disabled, release]
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const press = dragRef.current
      if (!press || press.pointerId !== e.pointerId) return
      // No button is down: the pointer came up where nothing heard it, so the press ends here.
      if (e.buttons === 0) {
        release()
        return
      }
      // Turned off under the pointer: nothing more changes.
      if (press.givenUp || disabled) return
      const dx = e.clientX - press.startX
      if (press.startValue === null) {
        // Up or down is no drag, and no click either once it has gone as far as a drag would.
        if (Math.abs(e.clientY - press.startY) >= DRAG_START_PX) movedRef.current = true
        if (Math.abs(dx) < press.slack) return
        // Read now and not at the press, which can have ended a typed edit in another field
        // that changes this one.
        press.startValue = value
        press.startEmpty = empty
        movedRef.current = true
      }
      const steps = Math.round(dx / DRAG_STEP_PX)
      // Against what the drag asked for last, not the value shown: a value that was not taken,
      // as a size with no room for it, is not asked for again on every move, and the value shown
      // is asked for when the drag comes back to it.
      const asked = press.asked ?? value
      // Back where it began, it holds what it began with, so there is nothing to record.
      press.asked =
        steps === 0
          ? putBack(press.startValue, asked, press.startEmpty)
          : apply(
              press.startValue + steps * getStep(e, step, fineStep, coarseStep),
              'stepped',
              asked
            )
      commitLater()
    },
    [value, empty, step, fineStep, coarseStep, disabled, apply, putBack, commitLater, release]
  )

  // Esc during a drag: the value goes back to where the drag began, and the adjustment ends
  // there, so nothing is recorded. The key does nothing else, such as close the dialog the field
  // is in, however long it is held with the pointer down. Any other key that can give a command
  // ends the drag as if it were let go, so the command starts from a finished adjustment and
  // the rest of the press changes nothing. Shift, Ctrl and Cmd only change the step.
  useLayoutEffect(() => {
    onDragKeyRef.current = (e) => {
      const press = dragRef.current
      if (!press || press.startValue === null) return
      if (e.key !== 'Escape') {
        if (canBeCommand(e.key) && !press.givenUp) release()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (press.givenUp) return
      press.givenUp = true
      putBack(press.startValue, press.asked ?? value, press.startEmpty)
      commitNow()
    }
  })

  // ── Click to edit ────────────────────────────────────────────

  // A small negative rounds to "-0.0"; show it as zero.
  const displayValue = mixed
    ? 'Mixed'
    : empty
      ? ''
      : (displayUnit ? formatDimension(value, displayUnit) : value.toFixed(precision)).replace(
          /^-(0(?:\.0+)?)$/,
          '$1'
        )
  // What the closed field is called after its name: "20.0mm", "Mixed" or "empty".
  const spokenValue = mixed ? displayValue : empty ? 'empty' : `${displayValue}${suffix ?? ''}`

  const startEditing = useCallback(() => {
    // Several different values: start empty, for one value that all of them take.
    setEditText(mixed ? '' : displayValue)
    typed.current = false
    setEditing(true)
  }, [displayValue, mixed])

  const onValueClick = useCallback(
    (e: React.MouseEvent) => {
      // Enter or Space with the pointer down: the field stays closed under the press.
      if (dragRef.current) return
      // A click the pointer makes ends a press, and one that moved opens nothing. Enter and
      // Space make a click with no press, and `detail` 0.
      if (e.detail > 0 && movedRef.current) return
      startEditing()
    },
    [startEditing]
  )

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
    } else if (entered && editText.trim() === '' && !empty) {
      onClear?.()
    }
    if (entered) onTyped?.(editText)
    commitNow()
  }, [editText, apply, displayUnit, commitNow, finishOthers, onTyped, onClear, empty])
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
      // With the pointer down on it, the field stays closed.
      if (e.nativeEvent.isComposing || dragRef.current) return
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
      // A press here calls off a drag on the canvas first: see `callOffDragOnCommand`.
      data-numeric-drag={disabled ? undefined : ''}
      className="flex min-w-0 items-center gap-1 text-xs"
    >
      {/* Label: drag it to change the value */}
      {label && (
        <span
          className={`text-zinc-500 select-none shrink-0 ${disabled ? '' : 'cursor-ew-resize touch-none'}`}
          // A drag at once: there is nothing here to click. Nothing is selected by it, and the
          // keyboard stays where it is.
          onPointerDown={(e) => {
            if (startPress(e, 0)) e.preventDefault()
          }}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onLostPointerCapture={onPointerUp}
        >
          {label}
        </span>
      )}

      {/* Value: drag it or the label to change it, click it to type, and in the open field the
          arrow keys step it. Shift makes a step fine and Cmd or Ctrl coarse. The wheel is left
          to whatever scrolls behind. No discrete spinner buttons by design. */}
      <div className={`relative flex min-w-0 items-center ${fill ? 'flex-1' : ''}`}>
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            // No password manager or browser offers to fill a measure in.
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            data-bwignore
            data-form-type="other"
            // Lets a dialog tell a number being typed from its other fields: see `AutoArrangeDialog`.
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
            aria-label={ariaLabel && `${ariaLabel}, ${spokenValue}`}
            aria-describedby={describedBy}
            disabled={disabled}
            className={`${width} bg-zinc-200/60 text-zinc-700 dark:bg-zinc-800/50 dark:text-zinc-300 font-mono text-xs text-right rounded px-1.5 py-0.5 hover:bg-zinc-300/60 dark:hover:bg-zinc-700/60 transition cursor-ew-resize touch-none disabled:cursor-default disabled:touch-auto disabled:hover:bg-zinc-200/60 dark:disabled:hover:bg-zinc-800/50`}
            // A drag once it has gone a little way, and until then a click, which opens the field.
            onPointerDown={(e) => void startPress(e, DRAG_START_PX)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onLostPointerCapture={onPointerUp}
            onClick={onValueClick}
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
