import { useId } from 'react'
import { FieldNote } from '@/components/FieldNote'
import { SidebarSection } from '@/components/SidebarSection'
import { NumericInput } from '@/components/ui/numeric-input'
import { useSelectToolForNewBaseplates } from '@/hooks/useBaseplateWork'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import type { LayoutEngine } from '@/layout-engine'
import { fillDrawer, planFill } from '@/lib/drawer'
import { focusRow } from '@/lib/focus-row'
import { BASEPLATE_LIMITS } from '../../../../shared/baseplates'
import type { DrawerData } from '../../../../shared/baseplates'
import { SECTION_NAMES } from '../../../../shared/names'
import { DrawerAlignment, DrawerCommand } from './DrawerAlignment'
import { HeadedFields } from './HeadedFields'

/** Choosing where a new baseplate goes lines none up. */
const NO_BASEPLATES: readonly string[] = []

/**
 * The properties of the drawer the baseplates go in (spec 014), shown while it is what is
 * selected: its inside width and depth, the clearance that stays free on every side, and Fill
 * space with the alignment it goes by.
 */
export default function DrawerProperties({
  engine,
  drawer
}: {
  engine: LayoutEngine
  drawer: DrawerData
}): React.JSX.Element {
  const align = useDrawerAlign()
  const selectToolForNew = useSelectToolForNewBaseplates()
  const fillNoteId = useId()
  const fill = planFill(drawer, align, engine.getGridConfig().size)
  const whyNoFill = 'problem' in fill ? fill.problem : null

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
        // On a row of its own, as drawn: the value runs to the panel's edge.
        fill={!isSide}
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
    <>
      <HeadedFields title={SECTION_NAMES.drawerProperties}>
        <div className="space-y-1">
          <div className="grid grid-cols-2 gap-1">
            {field('width', 'W', 'Space width')}
            {field('depth', 'D', 'Space depth')}
          </div>
          {field('clearance', 'Clearance', 'Space clearance on each side')}
        </div>
      </HeadedFields>

      <SidebarSection title={SECTION_NAMES.fill}>
        <div className="space-y-1.5">
          <DrawerAlignment engine={engine} ids={NO_BASEPLATES} />
          <DrawerCommand
            label="Fill space"
            noteId={whyNoFill ? fillNoteId : null}
            onRun={() => {
              const id = fillDrawer(engine, align)
              selectToolForNew()
              // The button goes with the drawer's properties, so the new baseplate's row takes
              // the keyboard. Left to the panel, it would go to whichever control of the
              // baseplate's properties is where the button was.
              if (id) focusRow(id)
            }}
          />
          {whyNoFill && <FieldNote id={fillNoteId}>{whyNoFill}</FieldNote>}
        </div>
      </SidebarSection>
    </>
  )
}
