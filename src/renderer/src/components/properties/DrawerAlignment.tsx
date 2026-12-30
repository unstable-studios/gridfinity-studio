import { Button } from '@unstable-studios/ui'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import type { LayoutEngine } from '@/layout-engine'
import { alignInDrawer } from '@/lib/drawer'
import type { DrawerAlign } from '@/lib/drawer'
import { flushPendingCommits } from '@/lib/pending-commits'

const ACROSS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' }
] as const
const DEEP = [
  { value: 'front', label: 'Front' },
  { value: 'middle', label: 'Middle' },
  { value: 'back', label: 'Back' }
] as const

/**
 * What the two groups are named for assistive tech. With baseplates they line those up. With
 * none, in the drawer's properties, nothing moves: they say where Fill drawer puts the baseplate.
 */
const GROUP_NAMES = {
  align: { across: 'Align across the drawer', deep: 'Align front to back' },
  fill: { across: 'Fill position across the drawer', deep: 'Fill position front to back' }
} as const

/**
 * Where baseplates go in the drawer (spec 014): left, center or right, and front, middle or
 * back. It is one choice for the whole window (`useDrawerAlign`), shown in a baseplate's
 * properties and in the drawer's, and Fill drawer and Pad to drawer go by it.
 *
 * Choosing one lines the baseplates `ids` up with it, as one undo step. With none, as in the
 * drawer's properties, it is only chosen, and the groups are named for that. `noteId` is the
 * note that says why it can't be used now, which is that there is no drawer.
 */
export function DrawerAlignment({
  engine,
  ids,
  noteId
}: {
  engine: LayoutEngine
  ids: readonly string[]
  noteId?: string
}): React.JSX.Element {
  const align = useDrawerAlign()
  const names = GROUP_NAMES[ids.length > 0 ? 'align' : 'fill']

  const choose = (to: Partial<DrawerAlign>): void => {
    // A field that is still being scrolled ends here, as an undo step of its own.
    flushPendingCommits()
    useDrawerAlign.setState(to)
    alignInDrawer(engine, ids, to)
  }

  const axis = <Axis extends keyof DrawerAlign>(
    key: Axis,
    name: string,
    options: ReadonlyArray<{ value: DrawerAlign[Axis]; label: string }>
  ): React.JSX.Element => (
    <ToggleGroup
      type="single"
      aria-label={name}
      aria-describedby={noteId}
      disabled={noteId !== undefined}
      className="grid grid-cols-3"
      value={align[key]}
      // Pressing the one that is chosen lines the baseplates up with it again.
      onValueChange={(to) => choose({ [key]: to || align[key] } as Partial<DrawerAlign>)}
    >
      {options.map(({ value, label }) => (
        <ToggleGroupItem
          key={value}
          value={value}
          className="justify-center px-1 py-1 disabled:opacity-50"
        >
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )

  return (
    <>
      {axis('across', names.across, ACROSS)}
      {axis('deep', names.deep, DEEP)}
    </>
  )
}

/**
 * Fill drawer or Pad to drawer: a button as wide as the panel, under the alignment it goes by.
 * `noteId` is the note that says why it can't be used now, or null when it can.
 */
export function DrawerCommand({
  label,
  noteId,
  onRun
}: {
  label: string
  noteId: string | null
  onRun: () => void
}): React.JSX.Element {
  return (
    <Button
      variant="outline"
      size="sm"
      // Disabled buttons stay in the tab order, so the reason can be found.
      className="w-full text-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      aria-disabled={noteId ? true : undefined}
      aria-describedby={noteId ?? undefined}
      onClick={() => {
        if (noteId) return
        // A field that is still being scrolled ends here, as an undo step of its own.
        flushPendingCommits()
        onRun()
      }}
    >
      {label}
    </Button>
  )
}
