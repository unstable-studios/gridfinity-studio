import type { LayoutShape } from '@/layout-engine/types'

const SHAPE_TYPE_LABELS: Record<LayoutShape['type'], string> = {
  rect: 'Rectangle',
  circle: 'Ellipse',
  polygon: 'Polygon',
  svgPath: 'Path',
  meshImport: 'Imported mesh',
  divider: 'Divider'
}

/** The name shown for a kind of shape. */
export function shapeTypeLabel(type: LayoutShape['type']): string {
  return SHAPE_TYPE_LABELS[type]
}

/** The name for a new shape of `type`: "Rectangle 3" after the highest "Rectangle" in `shapes`. */
export function nextShapeName(shapes: LayoutShape[], type: LayoutShape['type']): string {
  return nextNumberedName(shapes, shapeTypeLabel(type))
}

/** `label` with the number after the highest it has in `shapes`. */
export function nextNumberedName(shapes: LayoutShape[], label: string): string {
  let max = 0
  for (const s of shapes) {
    const name = s.metadata?.name as string | undefined
    if (name?.startsWith(label + ' ')) {
      const num = parseInt(name.slice(label.length + 1), 10)
      if (!isNaN(num) && num > max) max = num
    }
  }
  return `${label} ${max + 1}`
}
