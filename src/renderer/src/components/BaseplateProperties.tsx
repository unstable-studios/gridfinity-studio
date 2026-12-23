import { useRef } from 'react'
import { Button } from '@unstable-studios/ui'
import { GridPicker } from '@/components/ui/grid-picker'
import { NumericInput } from '@/components/ui/numeric-input'
import type { NumericChange } from '@/components/ui/numeric-input'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutBaseplate } from '@/layout-engine/types'
import { BASEPLATE_OVERLAP_TEXT, baseplateName, resizeBaseplate } from '@/lib/baseplates'
import { removeItems } from '@/lib/remove-items'
import { editedValue, shared } from '@/lib/selection-fields'
import { BASEPLATE_LIMITS, overlappingBaseplates } from '../../../shared/baseplates'
import NameField from './NameField'
import { SidebarSection } from './Sidebar'

type UnitsKey = 'widthUnits' | 'depthUnits'

/** The properties of the selected baseplates (spec 014). */
export default function BaseplateProperties({
  engine,
  baseplates
}: {
  engine: LayoutEngine
  baseplates: LayoutBaseplate[]
}): React.JSX.Element {
  const single = baseplates.length === 1 ? baseplates[0] : null
  const name = shared(baseplates.map(baseplateName))
  const overlapping = overlappingBaseplates(engine.getAllBaseplates(), engine.getGridConfig().size)

  // As for bins: a typed size goes to every one, and a step adds to each the same, counted
  // from where each was when the scrub or burst began.
  const start = useRef<{ key: UnitsKey; units: Map<string, number> } | null>(null)
  const editUnits = (key: UnitsKey, value: number, how: NumericChange): void => {
    if (start.current?.key !== key) {
      start.current = { key, units: new Map(baseplates.map((plate) => [plate.id, plate[key]])) }
    }
    const { units } = start.current
    const first = units.get(baseplates[0].id) ?? baseplates[0][key]
    engine.batch(() => {
      for (const plate of baseplates) {
        const own = units.get(plate.id) ?? plate[key]
        const next = Math.round(editedValue(how, value, own, first))
        resizeBaseplate(engine, plate.id, { [key]: next })
      }
    })
    if (how === 'typed') start.current = null
  }
  const unitsField = (label: string, ariaLabel: string, key: UnitsKey): React.JSX.Element => {
    const units = shared(baseplates.map((plate) => plate[key]))
    return (
      <NumericInput
        label={label}
        ariaLabel={ariaLabel}
        value={units.value}
        mixed={units.mixed}
        suffix="u"
        step={1}
        min={1}
        max={BASEPLATE_LIMITS.cells}
        precision={0}
        onChange={(value, how) => editUnits(key, value, how)}
        onCommit={() => {
          start.current = null
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      <SidebarSection
        title={single ? 'Baseplate properties' : `${baseplates.length} baseplates selected`}
      >
        <div className="space-y-3 text-xs">
          <label className="flex items-center gap-2">
            <span className="text-zinc-500">Name</span>
            <NameField
              aria-label={single ? 'Baseplate name' : 'Name'}
              className="px-2 py-1 text-xs"
              value={name.mixed ? '' : name.value}
              placeholder={name.mixed ? 'Mixed' : undefined}
              // Every selected baseplate takes the name, as one change.
              onRename={(to) =>
                engine.batch(() => {
                  for (const { id } of baseplates) engine.updateBaseplate(id, { name: to })
                })
              }
            />
          </label>
          {single && (
            <GridPicker
              width={single.widthUnits}
              depth={single.depthUnits}
              onChange={(widthUnits, depthUnits) =>
                resizeBaseplate(engine, single.id, { widthUnits, depthUnits })
              }
            />
          )}
          <div className="grid grid-cols-2 gap-1">
            {unitsField('W', 'Width', 'widthUnits')}
            {unitsField('D', 'Depth', 'depthUnits')}
          </div>
          {single && overlapping.has(single.id) && (
            <div className="flex items-start gap-1 text-[10px] leading-tight text-amber-700 dark:text-amber-400">
              <span aria-hidden="true">⚠</span>
              <span>{BASEPLATE_OVERLAP_TEXT}</span>
            </div>
          )}
        </div>
      </SidebarSection>

      <Button
        variant="outline"
        className="w-full text-red-500 border-red-500/30 hover:bg-red-500/10"
        onClick={() =>
          removeItems(
            engine,
            baseplates.map((plate) => plate.id)
          )
        }
      >
        Delete selected
      </Button>
    </div>
  )
}
