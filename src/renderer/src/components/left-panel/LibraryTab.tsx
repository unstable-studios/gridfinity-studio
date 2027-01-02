import { useEffect, useRef } from 'react'
import { usePocketLibrary } from '@/hooks/usePocketLibrary'
import { STOCK_KIND, entryKey, pickedEntry, stockSections } from '@/lib/library-sections'
import type { LibrarySection } from '@/lib/library-sections'
import { LEFT_TAB_NAMES } from '../../../../shared/names'
import LibraryList from './LibraryList'
import type { LibraryListHandle } from './LibraryList'
import PocketLibraryFields from './PocketLibraryFields'

/**
 * The fields that show under the list for each kind of entry, by the kind: a component that is
 * given the picked entry's id. A kind of entry added to the list is one more line here.
 */
export type LibraryKinds = Readonly<Record<string, React.ComponentType<{ id: string }>>>

const KINDS: LibraryKinds = { [STOCK_KIND]: PocketLibraryFields }

/** The pocket library never changes while the app runs, so its sections are made once. */
const STOCK_SECTIONS = stockSections()

interface LibraryTabProps {
  /** What the list holds. Left out, the pocket library by category. */
  sections?: readonly LibrarySection[]
  /** The fields of each kind of entry in `sections`. Left out, the stock items' alone. */
  kinds?: LibraryKinds
}

/**
 * The left panel's Library tab: the list of what can be added, by section, and under it, past a
 * rule, the fields of the row that is picked, which end with the button that adds it.
 *
 * A row is always picked (`pickedEntry`): the first until another is, and then the one that was
 * left (`usePocketLibrary`). So the fields are never empty, as the Item dropdown this took the
 * place of always held an item.
 *
 * The fields come straight after the list, which is as tall as its rows while the panel has the
 * room. In a shorter window the list is the part that gives way and scrolls: the fields keep
 * their height, so the tabs above and the button below stay where they can be reached. The list
 * keeps room for a title and three rows at the least. A panel too short even for that and the
 * fields scrolls the tab as a whole; the smallest window (`src/main/window-size.ts`) is taller
 * than that.
 *
 * `openPocketLibrary` asks for the keyboard (`focus`), and the picked row takes it once the tab
 * is drawn. A click on the tab itself leaves the keyboard on the tab, as tabs do.
 */
export default function LibraryTab({
  sections = STOCK_SECTIONS,
  kinds = KINDS
}: LibraryTabProps): React.JSX.Element {
  const picked = usePocketLibrary((s) => s.picked)
  const focus = usePocketLibrary((s) => s.focus)
  const list = useRef<LibraryListHandle>(null)

  useEffect(() => {
    if (!focus) return
    list.current?.focus()
    usePocketLibrary.setState({ focus: false })
  }, [focus])

  const entry = pickedEntry(sections, picked)
  const Fields = entry !== null && Object.hasOwn(kinds, entry.kind) ? kinds[entry.kind] : null

  return (
    <div
      data-library-tab=""
      className="flex min-h-0 flex-1 flex-col panel-scroll"
      // It scrolls only in a panel shorter than any window makes it, so it keeps no room for a
      // scrollbar: the list's own is at the panel's edge, where the outline's is.
      style={{ scrollbarGutter: 'auto' }}
    >
      <LibraryList
        ref={list}
        label={LEFT_TAB_NAMES.library}
        sections={sections}
        picked={entry === null ? '' : entryKey(entry)}
        onPick={(to) => usePocketLibrary.setState({ picked: entryKey(to) })}
        // The least is a title's line and three rows, under the space the list keeps at its top.
        className="min-h-[108px] flex-initial pl-4 pr-2 pt-1.5"
      />
      {entry !== null && Fields !== null && (
        <div
          data-library-fields=""
          className="mx-4 flex-none border-t border-zinc-300 pb-4 pt-[10px] dark:border-zinc-700"
        >
          <Fields id={entry.id} />
        </div>
      )}
    </div>
  )
}
