import { useId, useMemo, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FieldNote } from '@/components/FieldNote'
import { DepthWarnings } from '@/components/WarningNote'
import { BIN_HEIGHT_LIMIT_TEXT, BIN_LIMITS, limitBinUnits } from '../../../../shared/bin-limits'
import { FILE_LIMITS, inRange, intoRange, rangeText } from '../../../../shared/file-limits'
import type { NumberRange } from '../../../../shared/file-limits'
import { zeroHoleSizes } from '../../../../shared/hole-parts'
import type { GridfinityConfig, TolerancePreset } from '../../../../shared/types/project'
import {
  DEFAULT_GRIDFINITY_CONFIG,
  TOLERANCE_PRESETS,
  newBinDefaults
} from '../../../../shared/types/project'

interface GridfinitySettingsProps {
  config: GridfinityConfig
  onChange: (config: GridfinityConfig) => void
  /** Bins or baseplates are sized for the base unit, so it can't be changed. */
  baseUnitLocked?: boolean
  /** What is wrong with pockets too deep for their bins, as `binFloorWarnings` says it. */
  depthWarnings?: string[]
}

const PRESET_KEYS: TolerancePreset[] = ['tight', 'standard', 'loose']

function detectTolerancePreset(tolerance: number): TolerancePreset | 'custom' {
  for (const key of PRESET_KEYS) {
    if (tolerance === TOLERANCE_PRESETS[key]) return key
  }
  return 'custom'
}

/** The size of the holes, or why none are cut although they are on. */
function holesText(holes: GridfinityConfig['magnetHoles']): string {
  const zero = holes.enabled ? zeroHoleSizes(holes) : []
  if (zero.length > 0) {
    return `No holes are cut: the ${zero.join(' and ')} ${zero.length === 1 ? 'is' : 'are'} 0 mm.`
  }
  return `${holes.diameter} mm diameter, ${holes.depth} mm deep`
}

export default function GridfinitySettings({
  config,
  onChange,
  baseUnitLocked = false,
  depthWarnings = []
}: GridfinitySettingsProps): React.JSX.Element {
  const activePreset = useMemo(() => detectTolerancePreset(config.tolerance), [config.tolerance])

  function selectPreset(preset: TolerancePreset): void {
    onChange({ ...config, tolerance: TOLERANCE_PRESETS[preset] })
  }

  const newBin = newBinDefaults(config)

  function updateNewBinHeight(raw: string): void {
    const value = Math.round(parseFloat(raw))
    if (!isNaN(value) && value >= 1)
      onChange({
        ...config,
        newBin: { ...newBin, heightUnits: limitBinUnits('heightUnits', value) }
      })
  }
  const depthWarningsId = useId()
  const depthWarningsShown = depthWarnings.length > 0 ? depthWarningsId : undefined
  const heightNoteId = useId()
  const baseUnitNoteId = useId()
  const heightAtLimit = newBin.heightUnits >= BIN_LIMITS.heightUnits

  function handleReset(): void {
    const defaults = structuredClone(DEFAULT_GRIDFINITY_CONFIG)
    // Existing bins and baseplates are sized for the current base unit, so it stays locked.
    onChange(
      baseUnitLocked
        ? { ...defaults, baseUnit: config.baseUnit, gridSpacing: config.gridSpacing }
        : defaults
    )
  }

  return (
    <div className="space-y-5">
      {/* Grid dimensions */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="mb-1 block">Base unit</Label>
          <LimitedInput
            name="Base unit"
            value={config.baseUnit}
            range={FILE_LIMITS.baseUnit}
            disabled={baseUnitLocked}
            describedBy={baseUnitLocked ? baseUnitNoteId : undefined}
            // Keep gridSpacing in sync with baseUnit
            onChange={(baseUnit) => onChange({ ...config, baseUnit, gridSpacing: baseUnit })}
          />
        </div>
        <div>
          <Label className="mb-1 block">Unit height</Label>
          <LimitedInput
            name="Unit height"
            value={config.unitHeight}
            range={FILE_LIMITS.unitHeight}
            describedBy={depthWarningsShown}
            onChange={(unitHeight) => onChange({ ...config, unitHeight })}
          />
        </div>
      </div>
      {baseUnitLocked && (
        <p id={baseUnitNoteId} className="text-xs text-zinc-500">
          Remove all bins and baseplates to change the base unit.
        </p>
      )}

      {/* Tolerance with inline preset */}
      <div>
        <Label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
          Tolerance
        </Label>
        <div className="flex items-center justify-between gap-4">
          <LimitedInput
            name="Tolerance"
            value={config.tolerance}
            range={FILE_LIMITS.tolerance}
            step={0.1}
            className="w-20"
            onChange={(tolerance) => onChange({ ...config, tolerance })}
          />
          <ToggleGroup
            type="single"
            value={activePreset === 'custom' ? '' : activePreset}
            onValueChange={(value) => {
              if (value) selectPreset(value as TolerancePreset)
            }}
          >
            {PRESET_KEYS.map((key) => (
              <ToggleGroupItem key={key} value={key} className="px-2">
                {key.charAt(0).toUpperCase() + key.slice(1)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>

      {/* Mounting options */}
      <div>
        <div className="space-y-3">
          <Label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Mounting options
          </Label>
          <ToggleRow
            label="Magnet holes"
            description={holesText(config.magnetHoles)}
            describedBy={depthWarningsShown}
            checked={config.magnetHoles.enabled}
            onCheckedChange={(checked) =>
              onChange({ ...config, magnetHoles: { ...config.magnetHoles, enabled: checked } })
            }
          />
          <ToggleRow
            label="Screw holes"
            description={holesText(config.screwHoles)}
            describedBy={depthWarningsShown}
            checked={config.screwHoles.enabled}
            onCheckedChange={(checked) =>
              onChange({ ...config, screwHoles: { ...config.screwHoles, enabled: checked } })
            }
          />
        </div>
        {/* The unit height and the holes can each cause these. The element is always here, so that
            a change in it is announced, and has no margin of its own while it is empty. */}
        <div role="status" id={depthWarningsId}>
          {depthWarnings.length > 0 && (
            <div className="pt-3">
              <DepthWarnings warnings={depthWarnings} />
            </div>
          )}
        </div>
      </div>

      {/* What a bin added from now on starts with. Bins already in the project keep theirs. */}
      <div className="space-y-3">
        <Label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          New bins
        </Label>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="Height"
            value={newBin.heightUnits}
            suffix="units"
            min={1}
            max={BIN_LIMITS.heightUnits}
            describedBy={heightAtLimit ? heightNoteId : undefined}
            onChange={updateNewBinHeight}
          />
        </div>
        {heightAtLimit && (
          <FieldNote id={heightNoteId}>A bin can be up to {BIN_HEIGHT_LIMIT_TEXT} high.</FieldNote>
        )}
        <ToggleRow
          label="Stacking lip"
          checked={newBin.hasLip}
          onCheckedChange={(checked) =>
            onChange({ ...config, newBin: { ...newBin, hasLip: checked } })
          }
        />
      </div>

      {/* Reset */}
      <Button variant="outline" size="sm" className="w-full" onClick={handleReset}>
        Reset to defaults
      </Button>
    </div>
  )
}

/* ── Internal sub-components ──────────────────────────────────────── */

/**
 * A length in mm that can go as far as a project file can hold. Each value typed within the
 * range is used at once. One outside it stays as text, with the range under the field, until
 * the field is left: then the nearest in the range is used.
 */
function LimitedInput({
  name,
  value,
  range,
  step = 1,
  disabled,
  className,
  describedBy,
  onChange
}: {
  name: string
  value: number
  range: NumberRange
  step?: number
  disabled?: boolean
  className?: string
  /** The id of what is said about the field elsewhere. */
  describedBy?: string
  onChange: (value: number) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  const noteId = useId()
  const typed = draft === null ? value : parseFloat(draft)
  const atLimit = value === range.least || value === range.most
  const showNote = !disabled && (atLimit || (!isNaN(typed) && !inRange(typed, range)))

  const settle = (): void => {
    if (draft === null) return
    setDraft(null)
    if (isNaN(typed)) return
    onChange(intoRange(typed, range))
  }

  return (
    <div>
      <div className="flex items-center gap-1.5">
        <Input
          type="number"
          aria-label={name}
          // No `min`: the arrow keys would count their steps from it, 7 to 7.01.
          step={step}
          aria-describedby={
            [describedBy, showNote && noteId].filter(Boolean).join(' ') || undefined
          }
          value={draft ?? value}
          disabled={disabled}
          className={className}
          onChange={(e) => {
            setDraft(e.target.value)
            const next = parseFloat(e.target.value)
            if (inRange(next, range)) onChange(next)
          }}
          onBlur={settle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') settle()
          }}
        />
        <span className="shrink-0 text-xs text-zinc-400 dark:text-zinc-500">mm</span>
      </div>
      {showNote && (
        <FieldNote id={noteId}>
          {name} can be {rangeText(range)}.
        </FieldNote>
      )}
    </div>
  )
}

function NumberField({
  label,
  value,
  suffix,
  step = 1,
  min,
  max,
  disabled,
  describedBy,
  onChange
}: {
  label: string
  value: number
  suffix?: string
  step?: number
  min?: number
  max?: number
  disabled?: boolean
  /** The id of a note about the field. */
  describedBy?: string
  onChange: (raw: string) => void
}): React.JSX.Element {
  return (
    <div>
      <Label className="mb-1 block">{label}</Label>
      <div className="flex items-center gap-1.5">
        <Input
          type="number"
          aria-label={label}
          step={step}
          min={min}
          max={max}
          aria-describedby={describedBy}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
        {suffix && (
          <span className="shrink-0 text-xs text-zinc-400 dark:text-zinc-500">{suffix}</span>
        )}
      </div>
    </div>
  )
}

function ToggleRow({
  label,
  description,
  describedBy,
  checked,
  onCheckedChange
}: {
  label: string
  description?: string
  /** The id of what is said about the switch elsewhere. */
  describedBy?: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}): React.JSX.Element {
  const switchId = useId()
  const descriptionId = useId()
  return (
    <div className="flex w-full items-center justify-between rounded-lg border border-transparent bg-zinc-100/80 px-3 py-2 text-sm dark:bg-zinc-800/80">
      <div>
        {/* Around the name only: a click on the description, as to select it, changes nothing. */}
        <label
          htmlFor={switchId}
          className="select-none font-medium text-zinc-800 dark:text-zinc-200"
        >
          {label}
        </label>
        {description && (
          <p id={descriptionId} className="text-xs text-zinc-500 dark:text-zinc-400">
            {description}
          </p>
        )}
      </div>
      <Switch
        id={switchId}
        aria-describedby={
          [description && descriptionId, describedBy].filter(Boolean).join(' ') || undefined
        }
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </div>
  )
}
