import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useLeftTab } from '@/hooks/useLeftTab'
import { LEFT_TABS } from '../../../../shared/names'
import type { LeftTabId } from '../../../../shared/names'
import { PanelList } from './LeftPanel'

const isLeftTab = (value: string): value is LeftTabId => LEFT_TABS.some(({ id }) => id === value)

/**
 * A tab: its name on a line of its own height, with a line under the chosen one that lies on the
 * rule under both. The kit's tab is a filled button in a column (Preferences), so its fill, its
 * padding and its corners are taken off here. The name of the chosen tab is heavier, as drawn.
 */
const TAB =
  '-mb-px h-7 rounded-none border-b-2 border-transparent bg-transparent px-0 py-0 text-[13px] leading-6 text-zinc-500 hover:bg-transparent hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-blue-500 data-[state=active]:border-blue-600 data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-zinc-900 dark:text-zinc-400 dark:hover:bg-transparent dark:hover:text-zinc-100 dark:data-[state=active]:border-blue-500 dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-white'

/** A tab's part of the panel: all the room under the tabs, and not drawn while another is chosen. */
const PART = 'flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden'

interface LeftPanelTabsProps {
  /** The sections of the outline, which scroll under the tabs. */
  outline: React.ReactNode
  /** The Library tab, which lays out its own list and fields. */
  library: React.ReactNode
}

/**
 * The two tabs of the left panel in Design, under the project's name: Outline, the project as a
 * list, and Library, what can be added to it. The tabs stay put and what is under them scrolls.
 * Which is chosen is `useLeftTab`. They are tabs as the pattern has them
 * (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/): a `tablist` that is one Tab stop, Left and
 * Right moving between the tabs and choosing as they go, and a `tabpanel` named by its tab.
 *
 * The outline stays mounted while the Library is chosen and is only not drawn, as it is while the
 * panel is folded away (`LeftPanel`): it comes back scrolled as it was, with the row a size is
 * added from as it was left, and a command can still open the rows over one of its rows. The
 * Library is drawn only while it is chosen: all it holds is in `usePocketLibrary`, and it works
 * out what Add would add after every change to the layout.
 *
 * Neither part is a Tab stop itself: each always holds something that is. The chosen one is
 * marked (`data-panel-listed`) for `lib/outline-panel.ts`, which puts the keyboard in it.
 */
export default function LeftPanelTabs({ outline, library }: LeftPanelTabsProps): React.JSX.Element {
  const tab = useLeftTab((s) => s.tab)
  const listed = (id: LeftTabId): '' | undefined => (tab === id ? '' : undefined)

  return (
    <Tabs
      value={tab}
      onValueChange={(to) => {
        if (isLeftTab(to)) useLeftTab.setState({ tab: to })
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <TabsList className="mx-4 h-7 flex-none flex-row gap-[18px] whitespace-nowrap border-b border-zinc-300 dark:border-zinc-700">
        {LEFT_TABS.map(({ id, name }) => (
          <TabsTrigger
            key={id}
            value={id}
            data-left-tab={id}
            // The chosen tab is the Tab stop. Left to itself the tab list keeps the tab that
            // last had the keyboard, and a tab chooses itself when the keyboard comes to it, so
            // after a command chose the other tab, Shift+Tab from under the tabs chose this one.
            tabIndex={tab === id ? 0 : -1}
            className={TAB}
          >
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent
        value="outline"
        forceMount
        tabIndex={-1}
        data-panel-listed={listed('outline')}
        className={PART}
      >
        <PanelList className="pt-3.5">{outline}</PanelList>
      </TabsContent>
      <TabsContent
        value="library"
        tabIndex={-1}
        data-panel-listed={listed('library')}
        className={PART}
      >
        {library}
      </TabsContent>
    </Tabs>
  )
}
