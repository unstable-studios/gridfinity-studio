import { FieldNote } from '@/components/FieldNote'
import NameField from '@/components/NameField'
import { SidebarSection } from '@/components/SidebarSection'
import type { LayoutEngine } from '@/layout-engine'
import { wholeBlocks } from '@/layout-engine/item-blocks'
import type { LayoutItemGroup } from '@/layout-engine/types'
import { itemGroupCount, itemGroupLabel } from '@/lib/item-group-commands'
import { PositionFields } from './PositionFields'
import { SECTION_NAMES } from '../../../../shared/names'

/** The name and place of the selected item group (spec 016), and why it can't be turned if so. */
export default function ItemGroupProperties({
  engine,
  itemGroup,
  members
}: {
  engine: LayoutEngine
  itemGroup: LayoutItemGroup
  members: string[]
}): React.JSX.Element {
  const hasPattern = members.some((id) => engine.getPattern(id))
  return (
    <SidebarSection title={SECTION_NAMES.groupProperties}>
      <div className="space-y-3 text-xs">
        <label className="flex items-center gap-2">
          <span className="text-zinc-500">Name</span>
          <NameField
            aria-label="Group name"
            className="px-2 py-1 text-xs"
            value={itemGroupLabel(itemGroup)}
            onRename={(name) => engine.renameItemGroup(itemGroup.id, name)}
          />
        </label>
        <div className="flex items-center justify-between">
          <span className="text-zinc-500">Items</span>
          <span className="text-zinc-700 dark:text-zinc-300">
            {itemGroupCount(itemGroup, members.length)}
          </span>
        </div>
        {itemGroup.kind === 'pockets' && (
          <PositionFields engine={engine} blocks={wholeBlocks(engine, members)} />
        )}
        {hasPattern && (
          <FieldNote>A pattern in it can’t be turned, so the group can’t be turned.</FieldNote>
        )}
      </div>
    </SidebarSection>
  )
}
