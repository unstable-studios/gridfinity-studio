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
  const label = shapeTypeLabel(type)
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
