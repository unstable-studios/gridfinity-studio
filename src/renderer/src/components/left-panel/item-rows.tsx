import { useRenaming } from '@/hooks/useEditCommands'
import type { LayoutItemGroup } from '@/layout-engine/types'
import { itemGroupCount, itemGroupLabel } from '@/lib/item-group-commands'
import type { ListSection } from '@/lib/item-group-commands'
import OutlineRow from './OutlineRow'
import type { OutlineRowProps } from './OutlineRow'
import type { ItemLists } from './useItemLists'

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
    onRenameStart: () => useRenaming.setState({ id })
  }
}

/** The row of an item group, above those of its members. */
function itemGroupRow(lists: ItemLists, itemGroup: LayoutItemGroup): RowElement {
  const { engine, renamingId, membersOf, isGroupSelected, handleRowClick, selectForMenu } = lists
  const { id } = itemGroup
  const name = itemGroupLabel(itemGroup)
  return (
    <OutlineRow
      key={id}
      id={id}
      depth={0}
      name={name}
      kind={itemGroupCount(itemGroup, membersOf.get(id)!.length)}
      selected={isGroupSelected(id)}
      {...renamingProps(renamingId, id, 'Group name', name, (next) =>
        engine?.renameItemGroup(id, next)
      )}
      onClick={(e) => handleRowClick(id, e)}
      onContextMenu={() => selectForMenu(id)}
    />
  )
}

/**
 * The rows of a list, all side by side: a row in a fragment of its own would be drawn anew, and
 * lose the keyboard, when the items around it are grouped or deleted.
 */
export function listRows<Item extends { id: string }>(
  lists: ItemLists,
  sections: ListSection<Item>[],
  rowsOf: (item: Item, depth: number) => RowElement[]
): RowElement[] {
  return sections.flatMap(({ itemGroup, items }) => [
    ...(itemGroup ? [itemGroupRow(lists, itemGroup)] : []),
    ...items.flatMap((item) => rowsOf(item, itemGroup ? 1 : 0))
  ])
}
