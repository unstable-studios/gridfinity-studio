import { Checkbox } from '@/components/ui/checkbox'
import { useExport } from '@/hooks/useExport'
import type { ExportCommands } from '@/hooks/useExport'
import { useProject } from '@/hooks/useProject'
import { cannotBuild } from '@/lib/build-limit'
import { itemLabel, itemNoun } from '@/lib/export-items'
import type { ExportItem } from '@/lib/export-items'
import { allCheckedState } from '@/lib/export-plan'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { SidebarSection } from '../SidebarSection'
import { SECTION_NAMES } from '../../../../shared/names'

/** What can be exported: the bins, then the baseplates. A project with neither says so. */
export default function ExportLists(): React.JSX.Element {
  const choice = useExport()
  const bins = choice.items.filter((item) => item.kind === 'bin')
  const baseplates = choice.items.filter((item) => item.kind === 'baseplate')

  return (
    <>
      {(bins.length > 0 || baseplates.length === 0) && (
        <SidebarSection title={`${SECTION_NAMES.bins} (${bins.length})`}>
          {bins.length === 0 ? (
            <p className="text-xs text-zinc-500">No bins yet. Add one in Design.</p>
          ) : (
            <ExportList items={bins} choice={choice} />
          )}
        </SidebarSection>
      )}

      {baseplates.length > 0 && (
        <SidebarSection title={`${SECTION_NAMES.baseplates} (${baseplates.length})`}>
          <ExportList items={baseplates} choice={choice} />
        </SidebarSection>
      )}
    </>
  )
}

/** The bins, or the baseplates: how each build is going, and a checkbox to export it. */
function ExportList({
  items,
  choice
}: {
  items: ExportItem[]
  /** Which of everything that can be exported is checked. */
  choice: ExportCommands
}): React.JSX.Element {
  const bakeStatus = useProject((s) => s.bakeStatus)
  const { baseUnit } = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const { items: all, chosen, setChecked, setAllChecked } = choice
  const checkedIds = new Set(chosen.map((item) => item.id))
  const { kind } = items[0]
  const checked = items.filter((item) => checkedIds.has(item.id)).length

  return (
    <div className="space-y-1">
      {items.length > 1 && (
        <label className="flex select-none items-center gap-2 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400">
          <Checkbox
            checked={allCheckedState(checked, items.length)}
            onCheckedChange={(to) => setAllChecked(kind, to === true)}
          />
          All {itemNoun(items)}
        </label>
      )}
      {items.map((item) => {
        const status = bakeStatus.get(item.id) ?? 'baking'
        const name = itemLabel(item)
        const pip =
          status === 'ready'
            ? { color: 'text-emerald-700 dark:text-emerald-500', label: '● Ready' }
            : status === 'error'
              ? {
                  color: 'text-red-700 dark:text-red-400',
                  label:
                    cannotBuild(item.kind, item, baseUnit) === 'too-large'
                      ? '⚠ Too large'
                      : '⚠ Failed'
                }
              : {
                  color: 'text-amber-700 dark:text-amber-500 animate-pulse',
                  label: '◌ Building…'
                }
        return (
          <label
            key={item.id}
            className="flex w-full select-none items-center gap-2 rounded-md bg-zinc-100/60 px-2 py-1.5 text-zinc-800 transition-colors hover:bg-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {all.length > 1 && (
              <Checkbox
                aria-label={`Export ${name}`}
                checked={checkedIds.has(item.id)}
                onCheckedChange={(to) => setChecked(item.id, to === true)}
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{name}</p>
              <p className="text-[10px] text-zinc-500">
                {item.widthUnits}×{item.depthUnits}
                {item.heightUnits !== undefined && ` (${item.heightUnits}u)`}
              </p>
            </div>
            <span className={`text-[10px] ${pip.color}`}>{pip.label}</span>
          </label>
        )
      })}
    </div>
  )
}
