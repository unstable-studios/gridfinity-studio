import { useId } from 'react'
import { Button } from '@unstable-studios/ui'
import { newDrawer } from '@/lib/drawer'
import { focusRow } from '@/lib/focus-row'
import { ROW_TOGGLE_CLASS } from '@/lib/list-row'
import { flushPendingCommits } from '@/lib/pending-commits'
import { DRAWER_ID } from '../../../../shared/baseplates'
import { SidebarSection } from '../SidebarSection'
import OutlineTree from './OutlineTree'
import { outlineRows } from './outline-rows'
import type { OutlineState } from './useOutline'
import { COMMAND_NAMES, SECTION_NAMES } from '../../../../shared/names'

/**
 * Space: what the baseplates go in, `drawer` in code (spec 014). A row with its size that selects
 * it, as a baseplate's row does, so that its properties show. With none, "No size set" and Set
 * size, which adds one. The row is the only thing in the window that selects the drawer: its
 * outline on the canvas takes no clicks.
 */
export default function SpaceSection({
  outline
}: {
  outline: OutlineState
}): React.JSX.Element | null {
  const { engine } = outline
  const { shown } = outline.outline.space
  const titleId = useId()
  if (!engine) return null

  return (
    <SidebarSection title={SECTION_NAMES.space} titleId={titleId}>
      {shown.length > 0 ? (
        <OutlineTree labelledBy={titleId}>{outlineRows(outline, shown)}</OutlineTree>
      ) : (
        <div className="flex items-center pl-2 text-xs text-zinc-600 dark:text-zinc-400">
          {/* The room a row keeps for its triangle, so that this starts where the rows' names do. */}
          <span className={ROW_TOGGLE_CLASS} aria-hidden="true" />
          <span className="font-medium">No size set</span>
          <Button
            variant="outline"
            size="sm"
            className="ml-auto text-xs"
            onClick={() => {
              // A field that is still being stepped ends here, as an undo step of its own.
              flushPendingCommits()
              const plates = [...outline.baseplates.values()]
              engine.setDrawer(newDrawer(plates, engine.getGridConfig().size))
              // As a new baseplate is: its size is the next thing to set. Selecting it starts
              // work on baseplates, whatever was worked on.
              engine.select([DRAWER_ID])
              // This button goes, so the new row takes the keyboard, and Delete removes it.
              focusRow(DRAWER_ID)
            }}
          >
            {COMMAND_NAMES.addDrawer}
          </Button>
        </div>
      )}
    </SidebarSection>
  )
}
