/**
 * Setting a divider's length, angle or thickness from the properties.
 */
import type { LayoutEngine } from '@/layout-engine'
import { isDivider } from '@/layout-engine/types'
import type { DividerShape } from '@/layout-engine/types'
import type { NumericChange } from '@/components/ui/numeric-input'
import { editedValue } from './selection-fields'
import {
  MAX_DIVIDER_THICKNESS,
  MIN_DIVIDER_LENGTH,
  MIN_DIVIDER_THICKNESS,
  clipToInside,
  dividerEnds,
  dividerFromEnds,
  rotationOf,
  shownAngle
} from '../../../shared/dividers'

export type DividerField = 'length' | 'angle' | 'thickness'

/** A field's value on a divider, as the properties show it. */
export function dividerValue(divider: DividerShape, field: DividerField): number {
  if (field === 'angle') return shownAngle(divider.rotation)
  return divider[field]
}

type Line = Pick<DividerShape, 'x' | 'y' | 'rotation' | 'length' | 'thickness'>

/**
 * `divider` with `field` set to `value`. The length and angle turn and stretch it about its
 * center, and it is then cut back to the inside of its bin's walls (`inside`). The thickness
 * stays between what a printer can make and `MAX_DIVIDER_THICKNESS`.
 */
export function withDividerValue(
  divider: Line,
  field: DividerField,
  value: number,
  inside: { halfWidth: number; halfDepth: number } | undefined
): Line {
  if (field === 'thickness') {
    const thickness = Math.min(MAX_DIVIDER_THICKNESS, Math.max(MIN_DIVIDER_THICKNESS, value))
    return { ...divider, thickness }
  }
  const line =
    field === 'length'
      ? { ...divider, length: Math.max(MIN_DIVIDER_LENGTH, value) }
      : { ...divider, rotation: rotationOf(value) }
  const clipped = inside && clipToInside(...dividerEnds(line), inside)
  if (!clipped) return line
  const cut = dividerFromEnds(...clipped)
  // Too little of it left inside: it stays as it was.
  if (cut.length < MIN_DIVIDER_LENGTH) return divider
  return { ...line, x: cut.x, y: cut.y, length: cut.length }
}

export interface DividerAdjuster {
  /**
   * A live step of `field` of the dividers `ids`. A typed value is given to each of them; a
   * step moves each by as much as it moves the first.
   */
  adjust(ids: readonly string[], field: DividerField, value: number, how?: NumericChange): void
  /** The adjustment has ended: record it as one change. */
  commit(): void
}

/**
 * Setting a field of one divider or several. Each step is shown live and the adjustment is
 * recorded once, when it ends, so it is a single undo step.
 */
export function dividerAdjuster(
  engine: Pick<LayoutEngine, 'getShape' | 'updateShape' | 'batch' | 'dividerTargets'>
): DividerAdjuster {
  let open: {
    ids: readonly string[]
    field: DividerField
    starts: Map<string, DividerShape>
  } | null = null

  const lineOf = (shape: DividerShape): Line => ({
    x: shape.x,
    y: shape.y,
    rotation: shape.rotation,
    length: shape.length,
    thickness: shape.thickness
  })

  const commit = (): void => {
    const start = open
    open = null
    if (!start) return
    engine.batch(() => {
      for (const [id, before] of start.starts) {
        const current = engine.getShape(id)
        if (!current || !isDivider(current)) continue
        const line = lineOf(current)
        // Ending where it began is not a change.
        if (JSON.stringify(line) !== JSON.stringify(lineOf(before))) engine.updateShape(id, line)
      }
    })
  }

  return {
    adjust(ids, field, value, how = 'stepped') {
      const same =
        open !== null &&
        open.field === field &&
        open.ids.length === ids.length &&
        open.ids.every((id, i) => id === ids[i])
      if (open && !same) commit()
      if (!open) {
        const starts = new Map<string, DividerShape>()
        for (const id of ids) {
          const shape = engine.getShape(id)
          if (shape && isDivider(shape)) starts.set(id, shape)
        }
        open = { ids, field, starts }
      }
      const firstShape = open.starts.get(ids[0])
      const first = firstShape ? dividerValue(firstShape, field) : 0
      for (const [id, start] of open.starts) {
        const own = dividerValue(start, field)
        const inside = start.groupId ? engine.dividerTargets(start.groupId)?.inside : undefined
        const next = withDividerValue(
          lineOf(start),
          field,
          editedValue(how, value, own, first),
          inside
        )
        engine.updateShape(id, next, { transient: true })
      }
    },
    commit
  }
}
