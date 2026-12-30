import { useRenaming } from '@/hooks/useEditCommands'
import type { LayoutItemGroup } from '@/layout-engine/types'
import { itemGroupCount, itemGroupLabel } from '@/lib/item-group-commands'
import type { ListSection } from '@/lib/item-group-commands'
import { RENAME_ROW_CLASS, listRowClass } from '@/lib/list-row'
import NameField from '../NameField'
import type { ItemLists } from './useItemLists'

/** "leaves a thin wall" -> "Leaves a thin wall." */
export function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

/** A row's indent for its depth in the tree. */
export function treeIndent(depth: number): React.CSSProperties | undefined {
  return depth === 0 ? undefined : { paddingLeft: `${0.5 + depth * 0.75}rem` }
}

/** The row of an item group, above those of its members. */
function itemGroupRow(lists: ItemLists, itemGroup: LayoutItemGroup): React.JSX.Element {
  const { engine, renamingId, membersOf, isGroupSelected, handleRowClick, selectForMenu } = lists
  const { id } = itemGroup
  if (renamingId === id) {
    return (
      <NameField
        key={id}
        autoFocus
        aria-label="Group name"
        className={RENAME_ROW_CLASS}
        value={itemGroupLabel(itemGroup)}
        onRename={(name) => engine?.renameItemGroup(id, name)}
        onDone={() => useRenaming.setState({ id: null })}
      />
    )
  }
  const isSelected = isGroupSelected(id)
  return (
    <button
      key={id}
      type="button"
      data-row={id}
      aria-pressed={isSelected}
      className={listRowClass(isSelected)}
      onClick={(e) => handleRowClick(id, e)}
      onDoubleClick={() => useRenaming.setState({ id })}
      onContextMenu={() => selectForMenu(id)}
    >
      <span className="font-medium">{itemGroupLabel(itemGroup)}</span>{' '}
      <span className="ml-1 opacity-60">
        {itemGroupCount(itemGroup, membersOf.get(id)!.length)}
      </span>
    </button>
  )
}

/**
 * The rows of a list, all side by side: a row in a fragment of its own would be drawn anew, and
 * lose the keyboard, when the items around it are grouped or deleted.
 */
export function listRows<Item extends { id: string }>(
  lists: ItemLists,
  sections: ListSection<Item>[],
  rowsOf: (item: Item, depth: number) => React.JSX.Element[]
): React.JSX.Element[] {
  return sections.flatMap(({ itemGroup, items }) => [
    ...(itemGroup ? [itemGroupRow(lists, itemGroup)] : []),
    ...items.flatMap((item) => rowsOf(item, itemGroup ? 1 : 0))
  ])
}
