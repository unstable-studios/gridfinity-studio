import {
  MenubarItem,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger
} from '@/components/ui/menubar'
import { useAppMode } from '@/hooks/useAppMode'
import { newFromExample } from '@/hooks/useFileShortcuts'
import { EXAMPLE_PROJECTS } from '@/lib/example-projects'
import { COMMAND_NAMES } from '../../../shared/names'

/**
 * File > New from example: the examples by name, so one can be opened with a project open. It
 * lists `EXAMPLE_PROJECTS`, which is the list the Welcome screen shows, so both have the same
 * examples in the same order. An example takes the open project's place, which asks first when
 * there is unsaved work (`newFromExample`). It opens as it does from the Welcome screen: on the
 * home view (`openingView` in the project store) and with the Select tool, whatever the project
 * before it was left with.
 */
export default function NewFromExampleMenu(): React.JSX.Element {
  const { mode, setActiveTool } = useAppMode()
  // Preview has no tool, and gets Select when Design is chosen.
  const opened = (): void => {
    if (mode === 'layout') setActiveTool('select')
  }
  return (
    <MenubarSub>
      <MenubarSubTrigger>{COMMAND_NAMES.newFromExample}</MenubarSubTrigger>
      <MenubarSubContent>
        {EXAMPLE_PROJECTS.map((example) => (
          <MenubarItem key={example.id} onSelect={() => void newFromExample(example, opened)}>
            {example.name}
          </MenubarItem>
        ))}
      </MenubarSubContent>
    </MenubarSub>
  )
}
