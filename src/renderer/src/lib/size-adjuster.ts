/**
 * Adjusting a pocket's size from the sidebar's fields: each step is shown live, and the
 * whole adjustment is recorded once, when it ends, so it is a single undo step.
 */
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { shapeSize, sizeFields, sizePatch } from './shape-size'
import type { SizeEdit } from './shape-size'

/** The size fields, by what they set. */
export type SizeKey = 'width' | 'height' | 'diameter' | 'cornerRadius'

export interface SizeAdjuster {
  /** A live step of field `key` on shape `id`. */
  adjust(id: string, key: SizeKey, value: number): void
  /** Field `key`'s adjustment has ended: record it, if it is still the one open. */
  commit(key: SizeKey): void
}

/**
 * An adjuster for `engine`. One adjustment is open at a time. A step in another field, as
 * when the wheel moves from R to W before R's adjustment has ended, records the open one
 * first, so each starts from the shape as the one before left it.
 */
export function sizeAdjuster(engine: Pick<LayoutEngine, 'getShape' | 'updateShape'>): SizeAdjuster {
  let open: { id: string; key: SizeKey; before: string; cornerRadius?: number } | null = null

  const finish = (): void => {
    const start = open
    open = null
    const current = start && engine.getShape(start.id)
    if (!start || !current) return
    const fields = sizeFields(current)
    // Ending where it began is not a change.
    if (JSON.stringify(fields) === start.before) return
    engine.updateShape(current.id, fields)
  }

  return {
    adjust(id, key, value) {
      if (open && (open.id !== id || open.key !== key)) finish()
      const current = engine.getShape(id)
      if (!current) return
      open ??= {
        id,
        key,
        before: JSON.stringify(sizeFields(current)),
        cornerRadius: current.type === 'rect' ? current.cornerRadius : undefined
      }
      // A side clamps the radius from the one the adjustment started with, so a radius taken
      // in as a side shrinks comes back as it grows.
      const startRadius = key === 'cornerRadius' ? undefined : open.cornerRadius
      const patch = sizePatch(current, { [key]: value } as SizeEdit, startRadius)
      if (patch) engine.updateShape(id, patch, { transient: true })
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
