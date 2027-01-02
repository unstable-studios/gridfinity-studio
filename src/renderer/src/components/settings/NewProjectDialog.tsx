import { useEffect, useId, useRef, useState } from 'react'
import { SidebarSection } from '@/components/SidebarSection'
import { WarningNote } from '@/components/WarningNote'
import { Checkbox } from '@/components/ui/checkbox'
import { NumericInput } from '@/components/ui/numeric-input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { Button } from '@unstable-studios/ui'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import { NO_SIZE_TO_FILL, ONE_SIDE_TO_FILL, planSpace } from '@/lib/new-project-space'
import type { NewSpace } from '@/lib/new-project-space'
import { BASEPLATE_LIMITS } from '../../../../shared/baseplates'
import { SECTION_NAMES } from '../../../../shared/names'
import type { TolerancePreset } from '../../../../shared/types/project'
import { TOLERANCE_PRESETS } from '../../../../shared/types/project'
import { loadNewProjectDefaults } from '@/lib/new-project-defaults'

/** What New project asks for. */
export interface NewProjectConfig {
  name: string
  baseUnit: number
  /** Without it, the project keeps the tolerance new projects start with. */
  tolerance?: number
  /** Without it, the project starts with no size set. */
  space?: NewSpace
}

interface NewProjectDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreate: (config: NewProjectConfig) => void
  /**
   * Where the keyboard goes as the dialog closes, when that is not where it was before it
   * opened. Call `preventDefault` on the event and put it there.
   */
  onCloseAutoFocus?: (event: Event) => void
}

/** The preset with this tolerance, if one has it. */
function presetFor(tolerance: number): TolerancePreset | null {
  const match = (['tight', 'standard', 'loose'] as const).find(
    (preset) => TOLERANCE_PRESETS[preset] === tolerance
  )
  return match ?? null
}

/** The two sides of the space, each with what its field is called. */
const SIDES = [
  { key: 'width', label: 'Width', name: 'Space width' },
  { key: 'depth', label: 'Depth', name: 'Space depth' }
] as const

type Side = (typeof SIDES)[number]['key']

/** The size typed for the space. A side is null while its field is empty. */
type TypedSize = Record<Side, number | null>

const NO_SIZE: TypedSize = { width: null, depth: null }

/**
 * What a space is, in the words of the plan (`docs/design/app-structure.md`, Words). A drawer is
 * one of its examples here, and the only place the window says the word: `window-words.test.ts`
 * and `e2e/space-words.spec.ts` each allow this sentence and no other.
 */
const SPACE_HELP = 'What the bins have to fit in: a drawer, a shelf or a box.'

/** Said when Create is pressed with one side of the space typed and the other empty. */
const ONE_SIDE_NOTE: Record<Side, string> = {
  width: 'Enter a width too, or clear the depth to set the space later.',
  depth: 'Enter a depth too, or clear the width to set the space later.'
}

const LABEL_CLASS = 'text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1 block'
const HELP_CLASS = 'text-xs leading-[17px] text-zinc-500 dark:text-zinc-400'

/**
 * New project: the name, the grid, and the space the project has to fit in, which can be left
 * empty. File > New project and the Welcome screen's button both open it.
 *
 * With a width and a depth, "Fill with a baseplate" can be ticked, and is to start with: the
 * project then starts with the one baseplate Fill space would add. The line under it is that
 * plan's own (`planSpace`), at the base unit the dialog shows and the alignment Fill space goes
 * by, so it says what Create makes. While it can add nothing the checkbox is dimmed, and the
 * line says the one thing that turns it back on: with one side typed, the other.
 *
 * Enter in the name creates the project, so with nothing typed it is one key. Enter in a number
 * enters that number, as in every number field. With one side of the space typed and the other
 * empty, Create makes nothing: it moves the keyboard to a note that says what to do.
 */
export default function NewProjectDialog({
  open,
  onOpenChange,
  onCreate,
  onCloseAutoFocus
}: NewProjectDialogProps): React.JSX.Element {
  const [name, setName] = useState('Untitled project')
  // The grid starts as new projects do: the person's saved defaults, or the app's.
  const [defaults, setDefaults] = useState(loadNewProjectDefaults)
  const [baseUnit, setBaseUnit] = useState(defaults.baseUnit)
  // No preset is picked when the saved tolerance is not one of them.
  const [preset, setPreset] = useState<TolerancePreset | null>(presetFor(defaults.tolerance))
  const [size, setSize] = useState(NO_SIZE)
  // Whether a baseplate is wanted, for when one fits. Ticked until it is unticked.
  const [wantsFill, setWantsFill] = useState(true)
  // Create was pressed with one side of the space empty, and the size is as it was then.
  const [refused, setRefused] = useState(false)
  const refusalNote = useRef<HTMLDivElement>(null)
  const nameId = useId()
  const spaceId = useId()
  const fillLineId = useId()
  const refusalId = useId()
  const align = useDrawerAlign()

  // Each time the dialog opens, start from the defaults as they are now: they may have been
  // saved in Preferences since it was last shown.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      const next = loadNewProjectDefaults()
      setDefaults(next)
      setName('Untitled project')
      setBaseUnit(next.baseUnit)
      setPreset(presetFor(next.tolerance))
      setSize(NO_SIZE)
      setWantsFill(true)
      setRefused(false)
    }
  }

  const { width, depth } = size
  const plan =
    width !== null && depth !== null ? planSpace({ width, depth }, align, baseUnit) : null
  const canFill = plan !== null && plan.baseplate !== null
  /** The side that is empty while the other is typed. */
  const missing: Side | null =
    (width === null) === (depth === null) ? null : width === null ? 'width' : 'depth'

  // The note has only just been drawn when the press that it answers asks for it.
  useEffect(() => {
    if (refused) refusalNote.current?.focus()
  }, [refused])

  const setSide = (side: Side, mm: number | null): void => {
    setSize((now) => ({ ...now, [side]: mm }))
    setRefused(false)
  }

  const handleCreate = (): void => {
    if (missing) {
      if (refused) refusalNote.current?.focus()
      else setRefused(true)
      return
    }
    onCreate({
      name: name.trim() || 'Untitled project',
      baseUnit,
      ...(preset ? { tolerance: TOLERANCE_PRESETS[preset] } : {}),
      ...(width !== null && depth !== null
        ? { space: { width, depth, fill: canFill && wantsFill, align } }
        : {})
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // In a window too short for it, it scrolls: the smallest window holds all of it.
        className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-sm"
        onCloseAutoFocus={onCloseAutoFocus}
        // Escape in a number being typed gives up the typing. It does not close the dialog.
        onEscapeKeyDown={(event) => {
          if (event.target instanceof Element && event.target.matches('[data-numeric-edit]')) {
            event.preventDefault()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>Set the grid and the space for this project.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div>
            <label htmlFor={nameId} className={LABEL_CLASS}>
              Name
            </label>
            <input
              id={nameId}
              type="text"
              className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
              value={name}
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              data-bwignore
              data-form-type="other"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                // Not while the key that opened the dialog is still held down.
                if (e.key === 'Enter' && !e.repeat) handleCreate()
              }}
              autoFocus
            />
          </div>

          <NumericInput
            label="Base unit"
            value={baseUnit}
            suffix="mm"
            step={1}
            min={10}
            max={100}
            precision={0}
            onChange={setBaseUnit}
          />

          <div>
            <label className={LABEL_CLASS}>Tolerance</label>
            <div className="flex gap-1.5">
              {(['tight', 'standard', 'loose'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                    preset === p
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700'
                  }`}
                  onClick={() => setPreset(p)}
                >
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                  <span className="block text-[10px] opacity-70">{TOLERANCE_PRESETS[p]} mm</span>
                </button>
              ))}
            </div>
            {preset === null && (
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Your default, {defaults.tolerance} mm.
              </p>
            )}
          </div>

          {/* A box of its own, a little wider than the fields over it, as drawn. */}
          <div className="-mx-2.5 rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700">
            <SidebarSection title={SECTION_NAMES.space} titleId={spaceId}>
              <div className="grid grid-cols-2 gap-2.5">
                {SIDES.map(({ key, label, name: fieldName }) => (
                  <NumericInput
                    key={key}
                    label={label}
                    ariaLabel={fieldName}
                    // Where a drag or an arrow key starts from while the field is empty.
                    value={size[key] ?? 0}
                    empty={size[key] === null}
                    suffix="mm"
                    fill
                    // As the space's own fields in Properties.
                    step={1}
                    precision={1}
                    min={1}
                    max={BASEPLATE_LIMITS.position}
                    onChange={(mm) => setSide(key, mm)}
                    onClear={() => setSide(key, null)}
                  />
                ))}
              </div>
              <p className={`${HELP_CLASS} mt-1.5`}>
                {SPACE_HELP}
                <br />
                Leave it empty to set it later.
              </p>
              {/* Always here, so that the note is announced when it comes. */}
              <div role="status">
                {refused && missing && (
                  <div className="mt-1.5">
                    <WarningNote id={refusalId} answers={refusalNote}>
                      {ONE_SIDE_NOTE[missing]}
                    </WarningNote>
                  </div>
                )}
              </div>
              <label
                className={`mt-2 flex select-none items-center gap-2 text-xs ${
                  canFill ? '' : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                <Checkbox
                  checked={canFill && wantsFill}
                  disabled={!canFill}
                  aria-describedby={fillLineId}
                  onCheckedChange={(on) => setWantsFill(on === true)}
                />
                Fill with a baseplate
              </label>
              <p id={fillLineId} className={`${HELP_CLASS} mt-0.5 pl-6`}>
                {plan ? plan.fillLine : missing ? ONE_SIDE_TO_FILL[missing] : NO_SIZE_TO_FILL}
              </p>
            </SidebarSection>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            aria-describedby={refused && missing ? refusalId : undefined}
            onClick={handleCreate}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
