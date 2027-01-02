import { useEffect, useRef } from 'react'
import { Button } from '@unstable-studios/ui'
import { showAppDialog } from '@/hooks/useAppDialogs'
import { useProject } from '@/hooks/useProject'
import { EXAMPLE_PROJECTS } from '@/lib/example-projects'
import StudioLogo from '../assets/StudioIcon.svg?react'
import NewProjectHost from './NewProjectHost'

const LIST_ROW_CLASS =
  'w-full truncate rounded-md px-2 py-1.5 text-left text-xs text-zinc-600 transition hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'

export default function WelcomeScreen(): React.JSX.Element {
  const { loadProject, openExample, recentProjects, loadRecentProjects } = useProject()
  const newProjectButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    loadRecentProjects()
  }, [loadRecentProjects])

  return (
    // In a short window the list of recent projects can be taller than the space: it scrolls.
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      {/* Auto margins center it, and still let the top be reached when it does not fit. The
          width is its own, so it does not follow the longest line in it. */}
      <div className="m-auto flex w-full max-w-sm flex-col items-center gap-8 py-6">
        <div className="flex flex-col items-center gap-2">
          <StudioLogo className="h-16 w-auto" />
          <h1 className="text-2xl font-bold tracking-tight">Gridfinity Studio</h1>
          <p className="text-sm text-zinc-500 text-center">
            {/* Two lines that break after the comma, as drawn. The space between them keeps it
                one sentence for a screen reader and for anything that reads the text. */}
            <span className="block">Plan a space, lay out its baseplates and bins,</span>{' '}
            <span className="block">and export them for printing.</span>
          </p>
        </div>

        <div className="flex flex-col gap-2 w-full">
          <Button
            ref={newProjectButton}
            className="w-full"
            onClick={() => showAppDialog('newProject')}
          >
            New project
          </Button>
          <Button variant="outline" className="w-full" onClick={() => void loadProject()}>
            Open project…
          </Button>
        </div>

        {/* A person coming back finds their own work first. */}
        {recentProjects.length > 0 && (
          <div className="w-full">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-2">
              Recent projects
            </p>
            <div className="space-y-1">
              {recentProjects.map((filePath) => (
                <button
                  key={filePath}
                  type="button"
                  className={LIST_ROW_CLASS}
                  onClick={() => void loadProject(filePath)}
                >
                  <span className="font-medium">{filePath.split(/[\\/]/).pop() ?? filePath}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="w-full">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 mb-2">
            Examples
          </p>
          <div className="space-y-1">
            {EXAMPLE_PROJECTS.map((example) => (
              <button
                key={example.id}
                type="button"
                className={LIST_ROW_CLASS}
                onClick={() => openExample(example)}
              >
                <span className="font-medium">{example.name}</span>{' '}
                <span className="ml-1 opacity-70">{example.description}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      {/* The dialog File > New project opens, which `AppHost` mounts once a project is open.
          Cancel and Esc put the keyboard back on the button, however the dialog was opened. */}
      <NewProjectHost
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          newProjectButton.current?.focus()
        }}
      />
    </div>
  )
}
