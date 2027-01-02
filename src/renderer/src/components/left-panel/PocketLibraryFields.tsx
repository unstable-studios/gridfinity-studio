import { useId, useMemo } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import { ReasonedButton } from '@/components/ui/reasoned-button'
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

/** One line of what is known of the item: what it is at the left, its value at the right. */
const DETAIL_CLASS = 'flex h-[18px] items-center justify-between gap-2 whitespace-nowrap'

/**
 * What shows under the Library tab's list while a stock item of the pocket library is picked
 * (`id`, its id in `lib/pocket-library.ts`): its name, what is known of it, how many to add, and
 * the button that adds them to the selected bin.
 */
export default function PocketLibraryFields({ id }: { id: string }): React.JSX.Element {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const kind = usePocketLibrary((s) => s.kind)
  const columns = usePocketLibrary((s) => s.columns)
  const rows = usePocketLibrary((s) => s.rows)
  const spacing = usePocketLibrary((s) => s.spacing)
  const set = usePocketLibrary.setState
  const ids = useId()
  const item = POCKET_LIBRARY.find((entry) => entry.id === id) ?? POCKET_LIBRARY[0]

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
    // A group named by the item, so a screen reader says whose fields these are.
    <div role="group" aria-labelledby={`${ids}-name`} className="text-xs">
      <p
        id={`${ids}-name`}
        data-library-item=""
        className="h-6 truncate text-[13px] font-semibold leading-4 text-zinc-800 dark:text-zinc-200"
      >
        {item.name}
      </p>

      <dl className="text-zinc-700 dark:text-zinc-200 [&_dt]:text-zinc-500 dark:[&_dt]:text-zinc-400">
        <div className={DETAIL_CLASS}>
          <dt>Largest size</dt>
          <dd>{sizeText(item.outline)}</dd>
        </div>
        <div className={DETAIL_CLASS}>
          <dt>Clearance</dt>
          <dd>{item.clearance} mm per side</dd>
        </div>
        <div className={DETAIL_CLASS}>
          <dt>Depth</dt>
          <dd>{item.depth} mm</dd>
        </div>
        <div className={DETAIL_CLASS}>
          <dt>Source</dt>
          {/* One line, as every line here is: a longer name than fits is cut with "…". */}
          <dd className="min-w-0 truncate">
            <a
              href={item.source.url}
              target="_blank"
              rel="noreferrer"
              className="text-blue-700 underline dark:text-blue-400"
            >
              {item.source.title}
            </a>
          </dd>
        </div>
      </dl>

      <div className="mt-1.5 space-y-1.5">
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
              fill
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
              fill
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
            fill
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

        <div>
          {/* Always there, so a screen reader hears the note when it comes. */}
          <div role="status" className={note ? 'mb-1' : undefined}>
            {note && <FieldNote id={`${ids}-note`}>{note}</FieldNote>}
          </div>
          <ReasonedButton
            size="sm"
            className="w-full"
            // Dimmed, it is the note above that says what is in the way.
            reasonId={result.ok ? null : `${ids}-note`}
            aria-describedby={result.ok && note ? `${ids}-note` : undefined}
            onClick={() => {
              if (engine && result.ok) addLibraryPockets(engine, result.plan)
            }}
          >
            {count === 1 ? 'Add pocket' : `Add ${count.toLocaleString('en-US')} pockets`}
          </ReasonedButton>
        </div>
      </div>
    </div>
  )
}
