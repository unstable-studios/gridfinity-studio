import { Button } from '@unstable-studios/ui'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { newDrawer } from '@/lib/drawer'
import { focusRow } from '@/lib/focus-row'
import { listRowClass } from '@/lib/list-row'
import { flushPendingCommits } from '@/lib/pending-commits'
import { DRAWER_ID } from '../../../../shared/baseplates'
import { numberText } from '../../../../shared/file-limits'
import EditContextMenu from '../EditContextMenu'
import { SidebarSection } from '../SidebarSection'
import { useBaseplates } from './useBaseplates'
import { SECTION_NAMES } from '../../../../shared/names'

/**
 * The drawer the baseplates go in (spec 014): a row with its size that selects it, as a
 * baseplate's row does, so that its properties show. With no drawer, a button that adds one.
 * The row is the only thing in the window that selects the drawer: its outline on the canvas
 * takes no clicks.
 */
export default function DrawerSection(): React.JSX.Element | null {
  const engine = useLayoutEngine()
  const plates = useBaseplates()
  const { selectedIds } = useEngineState()
  if (!engine) return null
  const drawer = engine.getDrawer()
  const isSelected = selectedIds.includes(DRAWER_ID)

  return (
    <SidebarSection title={SECTION_NAMES.drawer}>
      {drawer ? (
        <EditContextMenu>
          <div>
            <button
              type="button"
              // For `focusRow`, as the rows of the lists have.
              data-row={DRAWER_ID}
              aria-pressed={isSelected}
              className={`${listRowClass(isSelected)} font-medium`}
              onClick={() => engine.select([DRAWER_ID])}
              // The menu acts on the selection, and a right-click on the canvas can't select it.
              onContextMenu={() => {
                if (!isSelected) engine.select([DRAWER_ID])
              }}
            >
              {/* Not an element of its own, so only the section's title reads as "Drawer" alone.
                  The space keeps the name and the size apart for screen readers. */}
              Drawer{' '}
              <span className="ml-1 font-normal opacity-60">
                {numberText(drawer.width)} × {numberText(drawer.depth)} mm
              </span>
            </button>
          </div>
        </EditContextMenu>
      ) : (
        <div className="flex items-center justify-between gap-2 pl-2 text-xs text-zinc-600 dark:text-zinc-400">
          <span className="font-medium">No drawer</span>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => {
              // A field that is still being scrolled ends here, as an undo step of its own.
              flushPendingCommits()
              engine.setDrawer(newDrawer(plates, engine.getGridConfig().size))
              // As a new baseplate is: its size is the next thing to set.
              engine.select([DRAWER_ID])
              // This button goes, so the new row takes the keyboard, and Delete removes it.
              focusRow(DRAWER_ID)
            }}
          >
            Add drawer
          </Button>
        </div>
      )}
    </SidebarSection>
  )
}
