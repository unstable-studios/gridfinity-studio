/**
 * Adjusting the size of one pocket or several from the properties' fields: each step is shown
 * live, and the whole adjustment is recorded once, when it ends, so it is a single undo step.
 */
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import type { NumericChange } from '@/components/ui/numeric-input'
import { shapeSize, sizeFields, sizePatch, sizesFromStart } from './shape-size'
import type { SizeEdit } from './shape-size'
import { editedValue } from './selection-fields'

/** The size fields, by what they set. */
export type SizeKey = 'width' | 'height' | 'diameter' | 'cornerRadius'

export interface SizeAdjuster {
  /**
   * A live step of field `key` on the shapes `ids`. A typed value is given to each of them;
   * a step moves each by as much as it moves the first.
   */
  adjust(ids: readonly string[], key: SizeKey, value: number, how?: NumericChange): void
  /** Field `key`'s adjustment has ended: record it, if it is still the one open. */
  commit(key: SizeKey): void
}

/** What field `key` shows for `shape`: a circle's W and H are its diameter. */
export function sizeValue(shape: LayoutShape, key: SizeKey): number {
  if (shape.type === 'rect') {
    if (key === 'cornerRadius') return shape.cornerRadius ?? 0
    return key === 'height' ? shape.height : shape.width
  }
  if (shape.type === 'circle') return (key === 'height' ? shape.radiusY : shape.radiusX) * 2
  const size = shapeSize(shape)
  return size?.kind === 'outline' ? (key === 'height' ? size.height : size.width) : 0
}

interface Start {
  shape: LayoutShape
  before: string
  cornerRadius?: number
  value: number
}

/**
 * An adjuster for `engine`. One adjustment is open at a time. A step in another field, as
 * when the wheel moves from R to W before R's adjustment has ended, records the open one
 * first, so each starts from the shapes as the one before left them.
 */
export function sizeAdjuster(
  engine: Pick<LayoutEngine, 'getShape' | 'updateShape' | 'batch'>
): SizeAdjuster {
  let open: { ids: readonly string[]; key: SizeKey; starts: Map<string, Start> } | null = null

  const finish = (): void => {
    const start = open
    open = null
    if (!start) return
    engine.batch(() => {
      for (const [id, { before }] of start.starts) {
        const current = engine.getShape(id)
        if (!current) continue
        const fields = sizeFields(current)
        // Ending where it began is not a change.
        if (JSON.stringify(fields) !== before) engine.updateShape(id, fields)
      }
    })
  }

  const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((id, i) => id === b[i])

  return {
    adjust(ids, key, value, how = 'stepped') {
      if (open && (!sameIds(open.ids, ids) || open.key !== key)) finish()
      if (!open) {
        const starts = new Map<string, Start>()
        for (const id of ids) {
          const shape = engine.getShape(id)
          if (!shape) continue
          starts.set(id, {
            shape,
            before: JSON.stringify(sizeFields(shape)),
            cornerRadius: shape.type === 'rect' ? shape.cornerRadius : undefined,
            value: sizeValue(shape, key)
          })
        }
        open = { ids, key, starts }
      }
      const first = open.starts.get(ids[0])?.value ?? 0
      for (const [id, start] of open.starts) {
        const current = engine.getShape(id)
        if (!current) continue
        // A side clamps the radius from the one the adjustment started with, so a radius taken
        // in as a side shrinks comes back as it grows.
        const startRadius = key === 'cornerRadius' ? undefined : start.cornerRadius
        const edit = { [key]: editedValue(how, value, start.value, first) } as SizeEdit
        const from = sizesFromStart(start.shape) ? start.shape : current
        const patch = sizePatch(from, edit, startRadius)
        if (patch) engine.updateShape(id, patch, { transient: true })
      }
    },
    commit(key) {
      if (open?.key === key) finish()
    }
  }
}

/**
 * Whether a shape's fields are an ellipse's W and H for the rest of its selection. Once they
 * are, they stay so: a shape stretched from a circle and then typed or scrubbed back to equal
 * sides keeps the field being used instead of trading it for a diameter mid-edit.
 */
export function staysEllipse(wasEllipse: boolean, shape: LayoutShape): boolean {
  return wasEllipse || shapeSize(shape)?.kind === 'ellipse'
}
