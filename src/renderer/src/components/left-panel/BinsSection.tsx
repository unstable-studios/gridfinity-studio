import { useMemo } from 'react'
import { useRenaming } from '@/hooks/useEditCommands'
import { usePrintBed } from '@/hooks/usePrintBed'
import { useProject } from '@/hooks/useProject'
import { storedName } from '@/lib/item-name'
import { RENAME_ROW_CLASS, listRowClass } from '@/lib/list-row'
import { binFootprint, tooBigBinIds, tooBigText } from '@/lib/print-bed'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import EditContextMenu from '../EditContextMenu'
import NameField from '../NameField'
import { SidebarSection } from '../SidebarSection'
import { listRows, sentence, treeIndent } from './item-rows'
import type { BinGroup, ItemLists } from './useItemLists'
import { SECTION_NAMES } from '../../../../shared/names'

/** Bins: a row for each bin, under its group's row when it is in one. Nothing with no bins. */
export default function BinsSection({ lists }: { lists: ItemLists }): React.JSX.Element | null {
  const { engine, selectedIds, renamingId, binGroups, binSections } = lists
  const { handleRowClick, selectForMenu } = lists
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG

  // Bins that do not fit the person's print bed. A warning, never a block.
  const printBed = usePrintBed()
  const tooBig = useMemo(
    () => new Set(tooBigBinIds(binGroups, gridfinity, printBed)),
    [binGroups, gridfinity, printBed]
  )

  const renameGroup = (id: string, name: string): void => {
    const group = engine?.getGroup(id)
    if (group) engine?.updateGroup(id, { metadata: { ...group.metadata, name } })
  }

  /** The row of a bin, `depth` steps into the tree. */
  const binRow = (group: BinGroup, depth: number): React.JSX.Element => {
    const meta = group.metadata
    const isSelected = selectedIds.includes(group.id)
    if (renamingId === group.id) {
      return (
        <NameField
          key={group.id}
          autoFocus
          aria-label="Bin name"
          className={RENAME_ROW_CLASS}
          value={storedName(meta) ?? 'Bin'}
          onRename={(name) => renameGroup(group.id, name)}
          onDone={() => useRenaming.setState({ id: null })}
        />
      )
    }
    return (
      <button
        key={group.id}
        type="button"
        data-row={group.id}
        data-bin-row={group.id}
        aria-pressed={isSelected}
        className={listRowClass(isSelected)}
        style={treeIndent(depth)}
        onClick={(e) => handleRowClick(group.id, e)}
        onDoubleClick={() => useRenaming.setState({ id: group.id })}
        onContextMenu={() => selectForMenu(group.id)}
      >
        <span className="font-medium">{storedName(meta) ?? 'Bin'}</span>
        {tooBig.has(group.id) && printBed && (
          <span
            className={`float-right pl-2 ${isSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
            title={sentence(tooBigText(binFootprint(meta, gridfinity), printBed))}
          >
            <span aria-hidden="true">⚠</span>
            <span className="sr-only">
              , {sentence(tooBigText(binFootprint(meta, gridfinity), printBed))}
            </span>
          </span>
        )}{' '}
        <span className="ml-1 opacity-60">
          {meta.widthUnits}×{meta.depthUnits} ({meta.heightUnits}u
          {meta.hollow === true && ', hollow'})
        </span>
      </button>
    )
  }

  if (binGroups.length === 0) return null
  return (
    <SidebarSection title={`${SECTION_NAMES.bins} (${binGroups.length})`}>
      <EditContextMenu>
        <div className="space-y-0.5">
          {listRows(lists, binSections, (group, depth) => [binRow(group, depth)])}
        </div>
      </EditContextMenu>
    </SidebarSection>
  )
}
