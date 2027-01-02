import { useId, useRef, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Checkbox } from '@/components/ui/checkbox'
import { NumericInput } from '@/components/ui/numeric-input'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { groupingLayout, indexItemGroups } from '@/layout-engine/item-groups'
import { useBedChoice } from '@/hooks/usePrintBed'
import { binsToArrange, planAutoArrange } from '@/lib/auto-arrange'
import type { ArrangeInto } from '@/lib/auto-arrange'
import { itemGroupLabel } from '@/lib/item-group-commands'
import { storedName } from '@/lib/item-name'
import { looseBoxes } from '@/lib/pattern-bounds'
import { printerName } from '@/lib/print-bed'
import { notifyArrangeBlocked, notifyBinsLeftOut } from '@/lib/project-notices'
import { useProject } from '@/hooks/useProject'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import { WarningNote } from './WarningNote'

type Into = 'smallest' | 'bed' | 'drawer'

/** The smallest and largest drawer side that can be typed, in mm. */
const DRAWER_LIMITS = { min: 42, max: 5000 }

/**
 * Auto-arrange bins (#576): pack the selected bins, or all of them, with no gaps on the grid,
 * into the smallest rectangle, the print bed or a drawer. One undo step.
 *
 * Nothing in it is dimmed, since nothing in the dialog would turn it back on. Print bed with no
 * printer chosen says where to choose one, and Arrange then arranges nothing. So does Arrange
 * with no bins, which the dialog says at its top.
 */
export function AutoArrangeDialog({
  open,
  onOpenChange
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const bedChoice = useBedChoice()
  const bed = bedChoice?.bed ?? null
  const printer = printerName(bedChoice)
  const tolerance =
    useProject((s) => s.project?.gridfinity.tolerance) ?? DEFAULT_GRIDFINITY_CONFIG.tolerance
  const [into, setInto] = useState<Into>('smallest')
  // What was typed here holds until the project's drawer changes.
  const [typed, setTyped] = useState({ width: 400, depth: 300, over: '' })
  const [allowRotation, setAllowRotation] = useState(false)

  // Read again on every change to the canvas (`tick`).
  void tick
  const own = engine?.getDrawer() ?? null
  const ownSize = own ? `${own.width} × ${own.depth}` : ''
  const drawer = own && typed.over !== ownSize ? own : typed
  const typeDrawer = (to: { width?: number; depth?: number }): void =>
    setTyped({ width: drawer.width, depth: drawer.depth, ...to, over: ownSize })
  const itemGroups = engine && indexItemGroups(groupingLayout(engine))
  const itemGroupOf = (id: string): string | null => itemGroups?.groupOf(id) ?? null
  const bins = engine ? binsToArrange(engine.getAllGroups(), selectedIds, itemGroupOf) : []
  const selected = bins.filter((bin) => selectedIds.includes(bin.id)).length
  // The others come along with their groups.
  const scope =
    selected > 0 && selected < bins.length
      ? selected === 1
        ? 'The selected bin and the rest of its group go'
        : `The ${selected} selected bins and the rest of their groups go`
      : bins.length === 1
        ? selected
          ? 'The selected bin goes'
          : 'The bin goes'
        : selected
          ? `The ${bins.length} selected bins go`
          : `All ${bins.length} bins go`
  // No printer chosen: there's no bed to pack into.
  const noBed = into === 'bed' && !bed
  const noBedId = useId()
  const noBedNote = useRef<HTMLDivElement>(null)

  const arrange = (): void => {
    if (!engine || bins.length === 0) return
    // Never dimmed, as a form's own button. Pressed with no bed to pack into, it is answered
    // with where to choose one.
    if (noBed) {
      noBedNote.current?.focus()
      return
    }
    const target: ArrangeInto =
      into === 'smallest'
        ? { kind: 'smallest' }
        : into === 'bed' && bed
          ? { kind: 'size', width: bed.width, depth: bed.depth }
          : { kind: 'size', width: drawer.width, depth: drawer.depth }
    const { size, origin } = engine.getGridConfig()
    const plan = planAutoArrange(
      engine.getAllGroups(),
      bins.map((bin) => bin.id),
      target,
      allowRotation,
      size,
      tolerance,
      looseBoxes(engine),
      origin,
      itemGroupOf
    )
    if (!engine.placeGroups(plan.placements)) {
      notifyArrangeBlocked()
      return
    }
    if (plan.left.length > 0) {
      notifyBinsLeftOut(
        plan.left.map((bin) => storedName(bin.metadata)),
        into === 'bed' ? 'bed' : 'drawer',
        allowRotation,
        engine
          .getItemGroups()
          .filter(({ id }) => plan.groupsTooLarge.includes(id))
          .map(itemGroupLabel)
      )
    }
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-sm"
        // Escape in a number being typed gives up the typing. It does not close the dialog.
        onEscapeKeyDown={(event) => {
          if (event.target instanceof Element && event.target.matches('[data-numeric-edit]')) {
            event.preventDefault()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Auto-arrange bins</DialogTitle>
          <DialogDescription>
            {bins.length === 0
              ? 'No bins to arrange. Add some in Design.'
              : `${scope} side by side on the grid, from the lower left of where they are.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-xs">
          <div className="space-y-1">
            <p id="arrange-into" className="text-zinc-500 dark:text-zinc-400">
              Area
            </p>
            <ToggleGroup
              type="single"
              aria-labelledby="arrange-into"
              className="flex w-full"
              value={into}
              onValueChange={(value) => {
                if (value === 'smallest' || value === 'bed' || value === 'drawer') setInto(value)
              }}
            >
              <ToggleGroupItem value="smallest" className="flex-1 justify-center">
                Smallest area
              </ToggleGroupItem>
              <ToggleGroupItem value="bed" className="flex-1 justify-center">
                Print bed
              </ToggleGroupItem>
              <ToggleGroupItem value="drawer" className="flex-1 justify-center">
                Space
              </ToggleGroupItem>
            </ToggleGroup>
            {into === 'bed' && bed && (
              <p className="text-[10px] leading-tight text-zinc-500 dark:text-zinc-400">
                {printer && `${printer}, `}
                {bed.width} × {bed.depth} mm, from Print.
              </p>
            )}
            {/* Always here, so that the warning is announced when it comes. */}
            <div role="status">
              {noBed && (
                <WarningNote id={noBedId} answers={noBedNote}>
                  Choose a printer in Print.
                </WarningNote>
              )}
            </div>
          </div>
          {into === 'drawer' && (
            <div className="grid grid-cols-2 gap-2">
              <NumericInput
                label="W"
                ariaLabel="Space width"
                value={drawer.width}
                suffix="mm"
                step={1}
                precision={1}
                min={DRAWER_LIMITS.min}
                max={DRAWER_LIMITS.max}
                onChange={(width) => typeDrawer({ width })}
              />
              <NumericInput
                label="D"
                ariaLabel="Space depth"
                value={drawer.depth}
                suffix="mm"
                step={1}
                precision={1}
                min={DRAWER_LIMITS.min}
                max={DRAWER_LIMITS.max}
                onChange={(depth) => typeDrawer({ depth })}
              />
            </div>
          )}
          <label className="flex select-none items-center gap-2 text-zinc-600 dark:text-zinc-300">
            <Checkbox
              checked={allowRotation}
              onCheckedChange={(checked) => setAllowRotation(checked === true)}
            />
            Allow rotation
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" aria-describedby={noBed ? noBedId : undefined} onClick={arrange}>
            Arrange
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
