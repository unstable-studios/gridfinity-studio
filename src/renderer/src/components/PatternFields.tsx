import { useState } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import NameField from './NameField'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutPattern } from '@/layout-engine/types'
import { patternLabel } from '@/lib/pattern-tree'
import {
  axesFromSettings,
  minSpacing,
  settingsFromAxes,
  sourceExtent,
  switchMeasure,
  toList,
  toPitch,
  type AxisName,
  type AxisSettings,
  type PatternMeasure,
  type PatternSettings
} from '@/lib/pattern-settings'
import { engineExpandOptions, enginePatternLayout, patternAdjuster } from '@/lib/pattern-edits'
import { patternWarningText, type PatternWarning } from '@/lib/pattern-warnings'
import type { Extent } from '../../../shared/patterns'
import { typedReach } from '../../../shared/file-limits'
import PatternSpacingList from './PatternSpacingList'

const AXIS_LABEL: Record<AxisName, string> = { x: 'X', y: 'Y' }

/** Count and spacing for one axis of a pattern: a pitch for every copy, or a list of them. */
export function PatternAxisFields({
  name,
  axis,
  length,
  onChange,
  onCommit
}: {
  name: AxisName
  axis: AxisSettings
  /** The source's length along the axis, so a switch of measure keeps the copies in place. */
  length: number
  onChange: (axis: AxisSettings) => void
  /** An adjustment is finished: a value typed, or a scrub let go. */
  onCommit?: () => void
}): React.JSX.Element {
  const label = AXIS_LABEL[name]
  return (
    <div role="group" aria-label={label} className="space-y-1">
      <div className="flex items-center justify-between">
        <p className="text-zinc-500 font-medium">{label}</p>
        <ToggleGroup
          type="single"
          aria-label={`Spacing mode ${label}`}
          value={axis.list ? 'list' : 'pitch'}
          onValueChange={(value) => {
            if (!value) return
            onChange(value === 'list' ? toList(axis) : toPitch(axis))
            onCommit?.()
          }}
        >
          <ToggleGroupItem value="pitch" className="px-2 py-0.5">
            Pitch
          </ToggleGroupItem>
          <ToggleGroupItem value="list" className="px-2 py-0.5">
            List
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <NumericInput
        // A list's count is its number of rows.
        disabled={axis.list !== undefined}
        label="Count"
        ariaLabel={`Count ${label}`}
        value={axis.count}
        step={1}
        fineStep={1}
        coarseStep={10}
        precision={0}
        min={1}
        onChange={(count) => onChange({ ...axis, count })}
        onCommit={onCommit}
      />
      {axis.list ? (
        <PatternSpacingList
          name={label}
          axis={axis}
          list={axis.list}
          length={length}
          onChange={onChange}
          onCommit={onCommit}
        />
      ) : (
        <PitchFields
          label={label}
          axis={axis}
          length={length}
          onChange={onChange}
          onCommit={onCommit}
        />
      )}
    </div>
  )
}

/** One spacing for every copy along an axis, and what it measures. */
function PitchFields({
  label,
  axis,
  length,
  onChange,
  onCommit
}: {
  label: string
  axis: AxisSettings
  length: number
  onChange: (axis: AxisSettings) => void
  onCommit?: () => void
}): React.JSX.Element {
  return (
    <>
      <NumericInput
        label="Spacing"
        ariaLabel={`Spacing ${label}`}
        value={axis.spacing}
        suffix="mm"
        step={1}
        fineStep={0.1}
        precision={1}
        min={minSpacing(axis.measure)}
        max={typedReach(axis.spacing)}
        onChange={(spacing) => onChange({ ...axis, spacing })}
        onCommit={onCommit}
      />
      <ToggleGroup
        type="single"
        aria-label={`Measure ${label}`}
        value={axis.measure}
        onValueChange={(value) => {
          if (!value) return
          onChange(switchMeasure(axis, value as PatternMeasure, length))
          onCommit?.()
        }}
      >
        <ToggleGroupItem value="center" className="px-2 py-0.5">
          Center to center
        </ToggleGroupItem>
        <ToggleGroupItem value="gap" className="px-2 py-0.5">
          Gap
        </ToggleGroupItem>
      </ToggleGroup>
    </>
  )
}

/** Both axes of a pattern, X then Y. */
export function PatternSettingsFields({
  settings,
  extent,
  onChange,
  onCommit
}: {
  settings: PatternSettings
  /** The size of the source, the box around all its copies for a pattern. */
  extent: Extent
  onChange: (settings: PatternSettings) => void
  onCommit?: () => void
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      {(['x', 'y'] as const).map((name) => (
        <PatternAxisFields
          key={name}
          name={name}
          axis={settings[name]}
          length={name === 'x' ? extent.width : extent.height}
          onChange={(axis) => onChange({ ...settings, [name]: axis })}
          onCommit={onCommit}
        />
      ))}
    </div>
  )
}

/** A hint or warning line, in the style of the other sidebar warnings. */
export function PatternNote({ id, text }: { id?: string; text: string }): React.JSX.Element {
  return (
    <div
      id={id}
      className="flex items-start gap-1 text-amber-700 dark:text-amber-400 text-[10px] leading-tight"
    >
      <span aria-hidden="true">⚠</span>
      <span>{text}</span>
    </div>
  )
}

/**
 * The pattern's settings, with the spacing last set for an axis with one copy. That axis is
 * not stored, so without this its fields would go back to the defaults.
 */
function withIdleAxes(stored: PatternSettings, idle: PatternSettings | null): PatternSettings {
  if (!idle) return stored
  const axis = (name: AxisName): AxisSettings => {
    if (stored[name].count > 1) return stored[name]
    const { list, ...rest } = idle[name]
    return { ...rest, count: 1, ...(list && { list: { ...list, values: [0] } }) }
  }
  return { x: axis('x'), y: axis('y') }
}

/**
 * The selected pattern's settings in the sidebar. Each change is one undo step, recorded when
 * the adjustment ends. A change that would pass a limit is refused, with the limit shown until
 * the pattern changes. Key it by the pattern's id, so nothing set for one pattern shows on the
 * next.
 */
export function PatternProperties({
  pattern,
  engine,
  warnings
}: {
  pattern: LayoutPattern
  engine: LayoutEngine
  warnings: PatternWarning[]
}): React.JSX.Element {
  const [adjuster] = useState(() => patternAdjuster(engine))
  const [refusal, setRefusal] = useState<{ pattern: string; text: string } | null>(null)
  const [idle, setIdle] = useState<PatternSettings | null>(null)
  const extent = sourceExtent(
    pattern.sourceId,
    enginePatternLayout(engine),
    engineExpandOptions(engine)
  )
  const stored = settingsFromAxes(pattern.axes, extent)
  const settings = stored && withIdleAxes(stored, idle)
  // A refusal stays shown only while the pattern is the one it was refused for.
  const problem = refusal?.pattern === JSON.stringify(pattern) ? refusal.text : null
  const report = (text: string | null): void =>
    setRefusal(text ? { pattern: JSON.stringify(engine.getPattern(pattern.id)), text } : null)

  return (
    <div className="space-y-2 text-xs">
      <label className="flex items-center gap-2">
        <span className="text-zinc-500">Name</span>
        <NameField
          aria-label="Pattern name"
          className="px-2 py-1 text-xs"
          value={patternLabel(pattern)}
          onRename={(name) => report(adjuster.change(pattern.id, { name }))}
        />
      </label>
      {settings ? (
        <PatternSettingsFields
          settings={settings}
          extent={extent}
          onChange={(next) => {
            setIdle(next)
            report(adjuster.adjust(pattern.id, { axes: axesFromSettings(next) }))
          }}
          onCommit={adjuster.commit}
        />
      ) : (
        <p className="text-zinc-500">Spacing along another direction can’t be edited here.</p>
      )}
      <div role="status">{problem && <PatternNote text={problem} />}</div>
      {warnings.map((warning) => (
        <PatternNote key={warning} text={patternWarningText(warning)} />
      ))}
    </div>
  )
}
