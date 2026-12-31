import { useEffect, useId, useMemo, useRef } from 'react'
import { Button } from '@unstable-studios/ui'
import { Label } from '@/components/ui/label'
import { NumericInput } from '@/components/ui/numeric-input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { usePocketLibrary } from '@/hooks/usePocketLibrary'
import { useProject } from '@/hooks/useProject'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import {
  MIN_SPACING,
  NO_LIBRARY_BIN_TEXT,
  addLibraryPockets,
  libraryBin,
  planLibraryPockets,
  type LibraryLayout,
  type LibraryResult
} from '@/lib/library-pockets'
import { POCKET_LIBRARY, sizeText } from '@/lib/pocket-library'
import { PATTERN_LIMITS } from '../../../../shared/patterns'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { FieldNote } from '../FieldNote'

const CATEGORIES = [...new Set(POCKET_LIBRARY.map((item) => item.category))]

/** The sidebar's Pocket library: an item, how many, and what adding them to the bin gives. */
export default function PocketLibraryFields(): React.JSX.Element {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const { itemId, kind, columns, rows, spacing, focus } = usePocketLibrary()
  const set = usePocketLibrary.setState
  const ids = useId()
  const item = POCKET_LIBRARY.find((entry) => entry.id === itemId) ?? POCKET_LIBRARY[0]

  const triggerRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!focus) return
    triggerRef.current?.focus()
    usePocketLibrary.setState({ focus: false })
  }, [focus])

  // By its id: the list of what is selected is a new one after every pan and zoom.
  const binId = engine && libraryBin(engine, selectedIds)?.id
  const result = useMemo((): LibraryResult => {
    const bin = engine && binId ? libraryBin(engine, [binId]) : null
    if (!engine || !bin) return { ok: false, problem: NO_LIBRARY_BIN_TEXT }
    const layout: LibraryLayout =
      kind === 'one'
        ? { kind }
        : kind === 'fill'
          ? { kind, spacing }
          : { kind, columns, rows, spacing }
    return planLibraryPockets(engine, bin, item, layout, gridfinity)
    // The tick stands for the layout: a new one means it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, binId, tick, item, kind, columns, rows, spacing, gridfinity])
  const note = result.ok ? result.plan.note : result.problem
  const count = result.ok ? result.plan.count : 1

  return (
    <div className="space-y-2 text-xs">
      <div className="space-y-1">
        <Label htmlFor={`${ids}-item`}>Item</Label>
        <Select value={item.id} onValueChange={(id) => set({ itemId: id })}>
          <SelectTrigger ref={triggerRef} id={`${ids}-item`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((category) => (
              <SelectGroup key={category}>
                <SelectLabel>{category}</SelectLabel>
                {POCKET_LIBRARY.filter((entry) => entry.category === category).map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-zinc-600 dark:text-zinc-300 [&_dt]:text-zinc-500 dark:[&_dt]:text-zinc-400">
        <dt>Largest size</dt>
        <dd>{sizeText(item.outline)}</dd>
        <dt>Clearance</dt>
        <dd>{item.clearance} mm per side</dd>
        <dt>Depth</dt>
        <dd>{item.depth} mm</dd>
        <dt>Source</dt>
        <dd>
          <a
            href={item.source.url}
            target="_blank"
            rel="noreferrer"
            className="text-blue-700 underline dark:text-blue-400"
          >
            {item.source.title}
          </a>
        </dd>
      </dl>

      <ToggleGroup
        type="single"
        aria-label="Pockets to add"
        className="flex w-full"
        value={kind}
        onValueChange={(value) => {
          if (value === 'one' || value === 'grid' || value === 'fill') set({ kind: value })
        }}
      >
        <ToggleGroupItem value="one" className="flex-1 justify-center">
          One
        </ToggleGroupItem>
        <ToggleGroupItem value="grid" className="flex-1 justify-center">
          Grid
        </ToggleGroupItem>
        <ToggleGroupItem value="fill" className="flex-1 justify-center">
          Fill bin
        </ToggleGroupItem>
      </ToggleGroup>

      {kind === 'grid' && (
        <div className="grid grid-cols-2 gap-2">
          <NumericInput
            label="Columns"
            ariaLabel="Columns"
            value={columns}
            step={1}
            precision={0}
            min={1}
            max={PATTERN_LIMITS.instances}
            onChange={(value) => set({ columns: value })}
          />
          <NumericInput
            label="Rows"
            ariaLabel="Rows"
            value={rows}
            step={1}
            precision={0}
            min={1}
            max={PATTERN_LIMITS.instances}
            onChange={(value) => set({ rows: value })}
          />
        </div>
      )}
      {kind !== 'one' && (
        <NumericInput
          label={kind === 'fill' ? 'Min. spacing' : 'Spacing'}
          ariaLabel={kind === 'fill' ? 'Minimum spacing' : 'Spacing'}
          value={spacing}
          suffix="mm"
          step={0.5}
          precision={2}
          min={MIN_SPACING}
          max={100}
          onChange={(value) => set({ spacing: value })}
        />
      )}

      <div role="status">{note && <FieldNote id={`${ids}-note`}>{note}</FieldNote>}</div>

      <Button
        size="sm"
        // Stays in the tab order while it can't run, so the note can be found.
        className="w-full aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
        aria-disabled={result.ok ? undefined : true}
        aria-describedby={note ? `${ids}-note` : undefined}
        onClick={() => {
          if (engine && result.ok) addLibraryPockets(engine, result.plan)
        }}
      >
        {count === 1 ? 'Add pocket' : `Add ${count.toLocaleString('en-US')} pockets`}
      </Button>
    </div>
  )
}
