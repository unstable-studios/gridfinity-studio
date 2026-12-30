import { useProjectName } from '@/hooks/useProjectName'
import { useLayoutEngineContext } from '@/layout-engine'

/**
 * The left panel itself: the floating panel, the project's name at its top, and the scrolling.
 * What it lists is given to it as sections, one under the other.
 *
 * Its element is the one `sidebarRef` holds. The canvas insets, the 3D camera's offset, the place
 * an imported SVG lands and the properties' focus fallback all read it, so it must stay the same
 * element whatever the sections are: mount this once and change only what is in it.
 */
export default function LeftPanel({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { sidebarRef } = useLayoutEngineContext()

  return (
    <aside
      ref={sidebarRef}
      // The right padding is 8px less than the left: `panel-scroll` keeps 8px for the scrollbar.
      className="absolute top-3 left-3 bottom-3 z-30 w-64 rounded-xl border border-zinc-300/60 bg-white/90 py-4 pl-4 pr-2 shadow-lg backdrop-blur-xl dark:border-zinc-700/60 dark:bg-zinc-900/90 panel-scroll"
    >
      <ProjectNameHeader />
      <div className="space-y-4">{children}</div>
    </aside>
  )
}

function ProjectNameHeader(): React.JSX.Element {
  const name = useProjectName()

  return (
    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-3 truncate">{name}</p>
  )
}
