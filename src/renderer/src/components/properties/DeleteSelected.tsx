import { Button } from '@unstable-studios/ui'
import type { LayoutEngine } from '@/layout-engine'
import { removeItems } from '@/lib/remove-items'
import { COMMAND_NAMES } from '../../../../shared/names'

/** The button under every kind of selection's properties, which removes what is selected. */
export function DeleteSelected({
  engine,
  ids
}: {
  engine: LayoutEngine
  ids: string[]
}): React.JSX.Element {
  return (
    <Button
      variant="outline"
      className="w-full text-red-500 border-red-500/30 hover:bg-red-500/10"
      onClick={() => removeItems(engine, ids)}
    >
      {COMMAND_NAMES.deleteSelected}
    </Button>
  )
}
