import { useId, useRef } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { GridPicker } from '@/components/ui/grid-picker'
import { NumericInput } from '@/components/ui/numeric-input'
import type { NumericChange } from '@/components/ui/numeric-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import { useProject } from '@/hooks/useProject'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutBaseplate } from '@/layout-engine/types'
import {
  BASEPLATE_OVERLAP_TEXT,
  baseplateName,
  finishAdjusting,
  renameBaseplates,
  resizeBaseplate,
  setPadding,
  setFeatureField,
  toggleFeature
} from '@/lib/baseplates'
import { leftOutText } from '@/lib/baseplate-params'
import { padToDrawer, planPad } from '@/lib/drawer'
import { editedValue, shared } from '@/lib/selection-fields'
import { BASEPLATE_FEATURES, baseplateCuts } from '../../../../shared/baseplate-features'
import type { BaseplateFeatureModule, FeatureField } from '../../../../shared/baseplate-features'
import {
  BASEPLATE_LIMITS,
  DEFAULT_BASEPLATE_SETTINGS,
  overlappingBaseplates
} from '../../../../shared/baseplates'
import type { BaseplatePadding } from '../../../../shared/baseplates'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { FieldNote } from '@/components/FieldNote'
import NameField from '@/components/NameField'
import { SidebarSection } from '@/components/SidebarSection'
import { WarningNote } from '@/components/WarningNote'
import { SECTION_NAMES } from '../../../../shared/names'
import { DrawerAlignment, DrawerCommand } from './DrawerAlignment'

type UnitsKey = 'widthUnits' | 'depthUnits'

/** Sets a value of each of `plates`, given by its place there, as one step of an adjustment. */
type Adjust = (plates: readonly LayoutBaseplate[], valueFor: (index: number) => number) => void

/**
 * Changes to a number of the selected baseplates. A typed one goes to every baseplate, and a step
 * adds to each the same, counted from where each was when the adjustment began.
 *
 * An entry, scrub or burst is one undo step, when it ends: until then a change is only shown. So
 * `adjust` makes a transient change, and the field's `onCommit` is `finish`.
 */
function useAdjustment(
  engine: LayoutEngine,
  baseplates: LayoutBaseplate[]
): {
  change: (key: string, values: number[], next: number, how: NumericChange, adjust: Adjust) => void
  finish: () => void
} {
  const start = useRef<{ key: string; plates: LayoutBaseplate[]; values: number[] } | null>(null)
  const idsOf = (plates: LayoutBaseplate[]): string[] => plates.map(({ id }) => id)
  const finish = (): void => {
    const from = start.current
    start.current = null
    if (from) finishAdjusting(engine, idsOf(from.plates))
  }
  return {
    finish,
    change: (key, values, next, how, adjust) => {
      const same =
        start.current?.key === key &&
        idsOf(start.current.plates).join() === idsOf(baseplates).join()
      if (!same) finish()
      const from = (start.current ??= { key, plates: baseplates, values })
      adjust(from.plates, (i) => editedValue(how, next, from.values[i], from.values[0]))
      // Steps after a typed value go on from it.
      if (how === 'typed') from.values = from.plates.map(() => next)
    }
  }
}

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

  const size = useAdjustment(engine, baseplates)
  const padding = useAdjustment(engine, baseplates)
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
        onChange={(next, how) => {
          const values = baseplates.map((plate) => plate[key])
          size.change(key, values, next, how, (plates, valueFor) =>
            engine.batch(() =>
              plates.forEach((cutsFrom, i) => {
                const size = { [key]: Math.round(valueFor(i)) }
                resizeBaseplate(engine, cutsFrom.id, size, { transient: true, cutsFrom })
              })
            )
          )
        }}
        onCommit={size.finish}
      />
    )
  }

  const paddingField = (label: string, side: keyof BaseplatePadding): React.JSX.Element => {
    const widths = baseplates.map((plate) => plate.padding[side])
    const { value, mixed } = shared(widths)
    return (
      <NumericInput
        label={label}
        ariaLabel={`Padding: ${label.toLowerCase()}`}
        value={value}
        mixed={mixed}
        suffix="mm"
        step={0.5}
        fineStep={0.1}
        coarseStep={5}
        precision={2}
        min={0}
        max={BASEPLATE_LIMITS.padding}
        onChange={(next, how) =>
          padding.change(side, widths, next, how, (plates, valueFor) => {
            const changing = plates.map(({ id }) => id)
            setPadding(engine, changing, side, valueFor, { transient: true })
          })
        }
        onCommit={padding.finish}
      />
    )
  }

  return (
    <>
      <SidebarSection
        title={
          single ? SECTION_NAMES.baseplateProperties : `${baseplates.length} baseplates selected`
        }
      >
        <div className="space-y-3 text-xs">
          <label className="flex items-center gap-2">
            <span className="text-zinc-500">Name</span>
            <NameField
              aria-label={single ? 'Baseplate name' : 'Name'}
              className="px-2 py-1 text-xs"
              value={name.mixed ? '' : name.value}
              placeholder={name.mixed ? 'Mixed' : undefined}
              onRename={(to) => {
                const ids = baseplates.map((plate) => plate.id)
                renameBaseplates(engine, ids, to)
              }}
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
            <WarningNote>{BASEPLATE_OVERLAP_TEXT}</WarningNote>
          )}
        </div>
      </SidebarSection>

      <SidebarSection title={SECTION_NAMES.padding}>
        <div className="grid grid-cols-2 gap-1">
          {paddingField('Left', 'left')}
          {paddingField('Right', 'right')}
          {paddingField('Front', 'front')}
          {paddingField('Back', 'back')}
        </div>
      </SidebarSection>

      <SidebarSection title={SECTION_NAMES.features}>
        <div className="space-y-2">
          {BASEPLATE_FEATURES.map((module) => (
            <FeatureSettings
              key={module.type}
              engine={engine}
              baseplates={baseplates}
              module={module}
            />
          ))}
        </div>
      </SidebarSection>

      <SidebarSection title={SECTION_NAMES.inTheDrawer}>
        <InTheDrawer engine={engine} baseplates={baseplates} />
      </SidebarSection>
    </>
  )
}

/**
 * Where the selected baseplates go in the drawer: lining them up in it, padding them out to its
 * sides, and whether the bins on a baseplate go along when it moves. That last one is a setting
 * of the whole project (`project.baseplates.moveContents`), not of these baseplates, and not an
 * undo step.
 */
function InTheDrawer({
  engine,
  baseplates
}: {
  engine: LayoutEngine
  baseplates: LayoutBaseplate[]
}): React.JSX.Element {
  const align = useDrawerAlign()
  const { moveContents } = useProject((s) => s.project?.baseplates ?? DEFAULT_BASEPLATE_SETTINGS)
  const updateBaseplates = useProject((s) => s.updateBaseplates)
  const [noDrawerId, padId] = [useId(), useId()]
  const drawer = engine.getDrawer()
  const ids = baseplates.map((plate) => plate.id)
  const pad = drawer && planPad(baseplates, drawer, align, engine.getGridConfig().size)
  const whyNoPad = pad && 'problem' in pad ? pad.problem : null

  return (
    <div className="space-y-1.5">
      <DrawerAlignment engine={engine} ids={ids} noteId={drawer ? undefined : noDrawerId} />
      <DrawerCommand
        label="Pad to drawer"
        noteId={drawer ? whyNoPad && padId : noDrawerId}
        onRun={() => padToDrawer(engine, ids, align)}
      />
      {!drawer && <FieldNote id={noDrawerId}>Add a drawer to align and pad to it.</FieldNote>}
      {whyNoPad && <FieldNote id={padId}>{whyNoPad}</FieldNote>}
      <label className="flex select-none items-center gap-2 pt-1 text-xs">
        <Checkbox
          checked={moveContents}
          onCheckedChange={(on) => updateBaseplates({ moveContents: on === true })}
        />
        Move contents with baseplate
      </label>
    </div>
  )
}

/** The checkbox for one feature and, once every selected baseplate has it, its settings. */
function FeatureSettings({
  engine,
  baseplates,
  module
}: {
  engine: LayoutEngine
  baseplates: LayoutBaseplate[]
  module: BaseplateFeatureModule
}): React.JSX.Element {
  const project = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const ids = baseplates.map((plate) => plate.id)
  const own = baseplates.flatMap((plate) => plate.features.filter((f) => f.type === module.type))
  const all = own.length === baseplates.length
  const leftOut = baseplates
    .flatMap((plate) => baseplateCuts(plate.features, project.baseUnit).leftOut)
    .find((one) => one.type === module.type)
  const blocked =
    module.type === 'binScrewHoles' &&
    baseplates.some((plate) =>
      ['magnetHoles', 'binScrewHoles'].every((type) => plate.features.some((f) => f.type === type))
    )

  const length = useAdjustment(engine, baseplates)

  const fieldOf = (field: FeatureField): React.JSX.Element => {
    const values = own.map((feature) => (feature as unknown as Record<string, unknown>)[field.key])
    const name = `${module.label}: ${field.label.toLowerCase()}`
    if (field.kind === 'choice') {
      const { value, mixed } = shared(values as string[])
      return (
        <div key={field.key} className="flex items-center gap-2 text-xs">
          <span className="text-zinc-500">{field.label}</span>
          <ToggleGroup
            type="single"
            aria-label={name}
            value={mixed ? '' : value}
            onValueChange={(to) => {
              if (to) setFeatureField(engine, ids, module.type, field.key, () => to)
            }}
          >
            {field.options.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value} className="px-2 py-0.5">
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )
    }
    const { value, mixed } = shared(values as number[])
    return (
      <NumericInput
        key={field.key}
        label={field.label}
        ariaLabel={name}
        value={value}
        mixed={mixed}
        suffix="mm"
        fill
        step={0.1}
        coarseStep={1}
        fineStep={0.05}
        precision={2}
        min={field.range.least}
        max={field.range.most}
        onChange={(next, how) =>
          length.change(field.key, values as number[], next, how, (plates, valueFor) => {
            const changing = plates.map(({ id }) => id)
            setFeatureField(engine, changing, module.type, field.key, valueFor, { transient: true })
          })
        }
        onCommit={length.finish}
      />
    )
  }

  return (
    <div className="space-y-1.5">
      <label className="flex select-none items-center gap-2 text-xs">
        <Checkbox
          checked={all ? true : own.length > 0 ? 'indeterminate' : false}
          onCheckedChange={(on) => toggleFeature(engine, ids, module.type, on === true, project)}
        />
        {module.label}
      </label>
      {all && <div className="space-y-1 pl-6">{module.fields.map(fieldOf)}</div>}
      <div role="status" className="space-y-1 pl-6 empty:hidden">
        {leftOut && (
          <p className="text-[10px] leading-tight text-amber-700 dark:text-amber-500">
            {leftOutText(leftOut)}
          </p>
        )}
        {blocked && !leftOut && (
          <FieldNote>A solid magnet blocks the screw in its corner.</FieldNote>
        )}
      </div>
    </div>
  )
}
