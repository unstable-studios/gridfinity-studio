import { useId, useMemo } from 'react'
import { usePrintBed } from '@/hooks/usePrintBed'
import { useProject } from '@/hooks/useProject'
import { storedName } from '@/lib/item-name'
import { binFootprint, tooBigBinIds, tooBigText } from '@/lib/print-bed'
import { sentence } from '@/lib/sentence'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { SidebarSection } from '../SidebarSection'
import OutlineRow from './OutlineRow'
import OutlineTree from './OutlineTree'
import { listRows, renamingProps } from './item-rows'
import type { RowElement } from './item-rows'
import type { BinGroup, ItemLists } from './useItemLists'
import { SECTION_NAMES } from '../../../../shared/names'

/** Bins: a row for each bin, under its group's row when it is in one. Nothing with no bins. */
export default function BinsSection({ lists }: { lists: ItemLists }): React.JSX.Element | null {
  const { engine, selectedIds, renamingId, binGroups, binSections } = lists
  const { handleRowClick, selectForMenu } = lists
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const titleId = useId()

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
  const binRow = (group: BinGroup, depth: number): RowElement => {
    const meta = group.metadata
    const name = storedName(meta) ?? 'Bin'
    return (
      <OutlineRow
        key={group.id}
        id={group.id}
        rowKind="bin"
        depth={depth}
        name={name}
        kind={`${meta.widthUnits}×${meta.depthUnits} (${meta.heightUnits}u${meta.hollow === true ? ', hollow' : ''})`}
        selected={selectedIds.includes(group.id)}
        warning={
          tooBig.has(group.id) && printBed
            ? sentence(tooBigText(binFootprint(meta, gridfinity), printBed))
            : undefined
        }
        {...renamingProps(renamingId, group.id, 'Bin name', name, (next) =>
          renameGroup(group.id, next)
        )}
        onClick={(e) => handleRowClick(group.id, e)}
        onContextMenu={() => selectForMenu(group.id)}
      />
    )
  }

  if (binGroups.length === 0) return null
  return (
    <SidebarSection title={`${SECTION_NAMES.bins} (${binGroups.length})`} titleId={titleId}>
      <OutlineTree labelledBy={titleId} multiselectable>
        {listRows(lists, binSections, (group, depth) => [binRow(group, depth)])}
      </OutlineTree>
    </SidebarSection>
  )
}
