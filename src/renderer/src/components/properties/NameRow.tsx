import NameField from '@/components/NameField'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { storedName } from '@/lib/item-name'
import { shared } from '@/lib/selection-fields'
import { shapeTypeLabel } from '@/lib/shape-labels'
import type { Bin } from './selection'

/** The name of the selected bins and shapes: one name for them all. */
export function NameRow({
  engine,
  bins,
  shapes
}: {
  engine: LayoutEngine
  bins: Bin[]
  shapes: LayoutShape[]
}): React.JSX.Element {
  const name = shared([
    ...bins.map((bin) => storedName(bin.metadata) ?? 'Bin'),
    ...shapes.map((shape) => storedName(shape.metadata) ?? shapeTypeLabel(shape.type))
  ])
  const label =
    bins.length + shapes.length > 1 ? 'Name' : bins.length === 1 ? 'Bin name' : 'Shape name'

  // Every selected item takes the name, as one change.
  const rename = (to: string): void => {
    engine.batch(() => {
      for (const bin of bins) {
        engine.updateGroup(bin.id, { metadata: { ...bin.metadata, name: to } })
      }
      for (const shape of shapes) {
        engine.updateShape(shape.id, { metadata: { ...shape.metadata, name: to } })
      }
    })
  }

  return (
    <label className="flex items-center gap-2">
      <span className="text-zinc-500">Name</span>
      <NameField
        aria-label={label}
        className="px-2 py-1 text-xs"
        value={name.mixed ? '' : name.value}
        placeholder={name.mixed ? 'Mixed' : undefined}
        onRename={rename}
      />
    </label>
  )
}
