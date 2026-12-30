import { useId } from 'react'
import { Button } from '@unstable-studios/ui'
import { NumericInput } from '@/components/ui/numeric-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useSelectToolForNewBaseplates } from '@/hooks/useBaseplateWork'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutBaseplate } from '@/layout-engine/types'
import { alignInDrawer, fillDrawer, newDrawer, padToDrawer, planFill, planPad } from '@/lib/drawer'
import type { DrawerAlign } from '@/lib/drawer'
import { flushPendingCommits } from '@/lib/pending-commits'
import { BASEPLATE_LIMITS } from '../../../../shared/baseplates'
import type { DrawerData } from '../../../../shared/baseplates'
import { FieldNote } from '../FieldNote'
import { SidebarSection } from '../SidebarSection'
import { useBaseplates } from './useBaseplates'
import { SECTION_NAMES } from '../../../../shared/names'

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

/** The drawer the baseplates go in (spec 014): its size, and lining them up in it. */
export default function DrawerSection(): React.JSX.Element | null {
  const engine = useLayoutEngine()
  const plates = useBaseplates()
  const { selectedIds } = useEngineState()
  if (!engine) return null
  const drawer = engine.getDrawer()
  const { size } = engine.getGridConfig()

  return (
    <SidebarSection title={SECTION_NAMES.drawer}>
      <div className="space-y-2">
        {drawer ? (
          <DrawerSize engine={engine} drawer={drawer} />
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="w-full text-xs"
            onClick={() => {
              flushPendingCommits()
              engine.setDrawer(newDrawer(plates, size))
            }}
          >
            Add drawer
          </Button>
        )}
        <DrawerActions
          engine={engine}
          drawer={drawer}
          selected={plates.filter((plate) => selectedIds.includes(plate.id))}
        />
        {drawer && (
          <Button
            variant="outline"
            size="sm"
            className="w-full border-red-500/30 text-xs text-red-500 hover:bg-red-500/10"
            onClick={() => {
              flushPendingCommits()
              engine.setDrawer(null)
            }}
          >
            Delete drawer
          </Button>
        )}
      </div>
    </SidebarSection>
  )
}

function DrawerSize({
  engine,
  drawer
}: {
  engine: LayoutEngine
  drawer: DrawerData
}): React.JSX.Element {
  const { position, padding } = BASEPLATE_LIMITS
  const field = (
    key: 'width' | 'depth' | 'clearance',
    label: string,
    ariaLabel: string
  ): React.JSX.Element => {
    const isSide = key !== 'clearance'
    return (
      <NumericInput
        label={label}
        ariaLabel={ariaLabel}
        value={drawer[key]}
        suffix="mm"
        step={isSide ? 1 : 0.1}
        precision={isSide ? 1 : 2}
        min={isSide ? 1 : 0}
        max={isSide ? position : padding}
        // Only shown until the entry, scrub or burst ends, so that it is one undo step.
        onChange={(value) => engine.setDrawer({ ...drawer, [key]: value }, { transient: true })}
        onCommit={() => engine.setDrawer(engine.getDrawer())}
      />
    )
  }
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-1">
        {field('width', 'W', 'Drawer width')}
        {field('depth', 'D', 'Drawer depth')}
      </div>
      {field('clearance', 'Clearance', 'Drawer clearance on each side')}
    </div>
  )
}

function DrawerActions({
  engine,
  drawer,
  selected
}: {
  engine: LayoutEngine
  drawer: DrawerData | null
  selected: LayoutBaseplate[]
}): React.JSX.Element {
  const align = useDrawerAlign()
  const selectToolForNew = useSelectToolForNewBaseplates()
  const [noDrawerId, fillId, padId] = [useId(), useId(), useId()]
  const { size } = engine.getGridConfig()
  const ids = selected.map((plate) => plate.id)

  const choose = (to: Partial<DrawerAlign>): void => {
    // A field that is still being scrolled ends here, as an undo step of its own.
    flushPendingCommits()
    useDrawerAlign.setState(to)
    alignInDrawer(engine, ids, to)
  }
  const fill = drawer && planFill(drawer, align, size)
  const pad = drawer && planPad(selected, drawer, align, size)
  const whyNoFill = fill && 'problem' in fill ? fill.problem : null
  const whyNoPad = pad && 'problem' in pad ? pad.problem : null

  const axis = <Axis extends keyof DrawerAlign>(
    key: Axis,
    name: string,
    options: ReadonlyArray<{ value: DrawerAlign[Axis]; label: string }>
  ): React.JSX.Element => (
    <ToggleGroup
      type="single"
      aria-label={name}
      aria-describedby={drawer ? undefined : noDrawerId}
      disabled={!drawer}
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
  /** `noteId` is the note that says why it can't be used now, or null when it can. */
  const button = (label: string, noteId: string | null, run: () => void): React.JSX.Element => (
    <Button
      variant="outline"
      size="sm"
      // Disabled buttons stay in the tab order, so the reason can be found.
      className="px-1 text-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      aria-disabled={noteId ? true : undefined}
      aria-describedby={noteId ?? undefined}
      onClick={() => {
        if (noteId) return
        flushPendingCommits()
        run()
      }}
    >
      {label}
    </Button>
  )

  return (
    <div className="space-y-1.5">
      {axis('across', 'Align across the drawer', ACROSS)}
      {axis('deep', 'Align front to back', DEEP)}
      <div className="grid grid-cols-2 gap-1">
        {button('Fill drawer', drawer ? whyNoFill && fillId : noDrawerId, () => {
          fillDrawer(engine, align)
          selectToolForNew()
        })}
        {button('Pad to drawer', drawer ? whyNoPad && padId : noDrawerId, () =>
          padToDrawer(engine, ids, align)
        )}
      </div>
      {!drawer && <FieldNote id={noDrawerId}>Add a drawer to align and fill it.</FieldNote>}
      {whyNoFill && <FieldNote id={fillId}>{whyNoFill}</FieldNote>}
      {whyNoPad && <FieldNote id={padId}>{whyNoPad}</FieldNote>}
    </div>
  )
}
