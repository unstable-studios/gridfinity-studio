import { startRenaming, useRenaming } from '@/hooks/useEditCommands'
import { baseplateName, renameBaseplates } from '@/lib/baseplates'
import { itemGroupCount, itemGroupLabel } from '@/lib/item-group-commands'
import { storedName } from '@/lib/item-name'
import type { OutlineRow as OutlineRowData } from '@/lib/outline'
import { patternCounts, patternLabel } from '@/lib/pattern-tree'
import { shapeTypeLabel } from '@/lib/shape-labels'
import OutlineRow from './OutlineRow'
import type { OutlineRowProps } from './OutlineRow'
import type { OutlineState } from './useOutline'
import { numberText } from '../../../../shared/file-limits'

/** A row of a list, as `OutlineTree` takes them. */
export type RowElement = React.ReactElement<OutlineRowProps>

/**
 * What a row whose name can be typed in place needs for it, as `OutlineRow` takes it.
 * `renamingId` is the row being renamed now (`useRenaming`).
 */
export function renamingProps(
  renamingId: string | null,
  id: string,
  label: string,
  value: string,
  onRename: (name: string) => void
): Pick<OutlineRowProps, 'renaming' | 'onRenameStart'> {
  return {
    renaming:
      renamingId === id
        ? { label, value, onRename, onDone: () => useRenaming.setState({ id: null }) }
        : undefined,
    onRenameStart: () => startRenaming(id)
  }
}

/** What a row reads and what its name is typed into, for the kind of item it stands for. */
function rowText(
  state: OutlineState,
  { id, kind }: OutlineRowData
): Pick<OutlineRowProps, 'name' | 'kind' | 'rowKind' | 'renaming' | 'onRenameStart'> {
  const { engine, renamingId } = state
  switch (kind) {
    case 'drawer': {
      // It is there while it has a row. The row reads "Size" and the size, as drawn: the space
      // has no name of its own to type, and its section's title says what it is.
      const { width, depth } = state.drawer!
      return { name: 'Size', kind: `${numberText(width)} × ${numberText(depth)} mm` }
    }
    case 'baseplate': {
      const plate = state.baseplates.get(id)!
      const name = baseplateName(plate)
      return {
        name,
        kind: `${plate.widthUnits}×${plate.depthUnits}`,
        ...renamingProps(
          renamingId,
          id,
          'Baseplate name',
          name,
          (next) => engine && renameBaseplates(engine, [id], next)
        )
      }
    }
    case 'bin': {
      const meta = state.bins.get(id)!.metadata
      const name = storedName(meta) ?? 'Bin'
      return {
        name,
        kind: `${meta.widthUnits}×${meta.depthUnits} (${meta.heightUnits}u${meta.hollow === true ? ', hollow' : ''})`,
        rowKind: 'bin',
        ...renamingProps(renamingId, id, 'Bin name', name, (next) => {
          const bin = engine?.getGroup(id)
          if (bin) engine?.updateGroup(id, { metadata: { ...bin.metadata, name: next } })
        })
      }
    }
    case 'shape': {
      const shape = state.shapes.get(id)!
      const name = storedName(shape.metadata) ?? shapeTypeLabel(shape.type)
      return {
        name,
        kind: shapeTypeLabel(shape.type),
        rowKind: 'shape',
        ...renamingProps(renamingId, id, 'Shape name', name, (next) => {
          const now = engine?.getShape(id)
          if (now) engine?.updateShape(id, { metadata: { ...now.metadata, name: next } })
        })
      }
    }
    case 'pattern': {
      const pattern = state.patterns.get(id)!
      // A pattern's name is not typed in its row.
      return { name: patternLabel(pattern), kind: patternCounts(pattern) }
    }
    case 'itemGroup': {
      const itemGroup = state.itemGroups.get(id)!
      const name = itemGroupLabel(itemGroup)
      return {
        name,
        kind: itemGroupCount(itemGroup, state.membersOf.get(id)!.length),
        ...renamingProps(renamingId, id, 'Group name', name, (next) =>
          engine?.renameItemGroup(id, next)
        )
      }
    }
  }
}

/**
 * The rows of a section of the outline, as elements, all side by side whatever their depth: a
 * row in an element of its own with the rows under it would be drawn anew, and lose the keyboard,
 * when the items around it are grouped or deleted. `rows` is the rows that show.
 *
 * A row's element has the item's id (`data-row`), which is what `focusRow` finds it by: Set size
 * and Fill space put the keyboard on the row of what they added.
 */
export function outlineRows(state: OutlineState, rows: readonly OutlineRowData[]): RowElement[] {
  return rows.map((row) => (
    <OutlineRow
      key={row.id}
      id={row.id}
      depth={row.depth}
      {...rowText(state, row)}
      selected={state.isSelected(row.id)}
      holdsSelection={state.holdsSelection.has(row.id)}
      open={row.open}
      onToggle={() => state.toggle(row.id)}
      warning={state.warnings.get(row.id)}
      onClick={(e) => state.handleRowClick(row.id, e)}
      onContextMenu={() => state.selectForMenu(row.id)}
    />
  ))
}
