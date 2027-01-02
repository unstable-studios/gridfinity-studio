import { useEffect, useId, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import { ChevronDownIcon, DownloadIcon, LoaderCircleIcon } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ReasonedButton } from '@/components/ui/reasoned-button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  dropWaitingExport,
  EXPORTING_TEXT,
  exportMenuPressedAway,
  useExport,
  useExporting,
  useExportMenuOpen,
  useWaitingExport
} from '@/hooks/useExport'
import { useProject } from '@/hooks/useProject'
import { buildProblems } from '@/lib/build-limit'
import { hasBinsInPlace, itemNoun } from '@/lib/export-items'
import { platesCount } from '@/lib/print-plates'
import { BINS_IN_PLACE_TEXT } from '@/lib/project-notices'
import { cn } from '@/lib/utils'
import { NotOnPlates } from './PlatesPanel'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import type { ExportFormat } from '../../../shared/types/export'
import { COMMAND_NAMES } from '../../../shared/names'

/** How Export's button is drawn. */
const BUTTON =
  'inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition select-none outline-none hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-zinc-950'

/** The two formats, in the order their buttons are in. */
const FORMATS = [
  { format: '3mf', variant: 'default', command: 'exportAs3mf' },
  { format: 'stl', variant: 'outline', command: 'exportAsStl' }
] as const

const BUILDING_TEXT = 'Building the model…'

/** What Export's button holds. */
function ButtonFace({ waiting = false }: { waiting?: boolean }): React.JSX.Element {
  return (
    <>
      {waiting ? (
        <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden />
      ) : (
        <DownloadIcon className="size-3.5" />
      )}
      {COMMAND_NAMES.export}
      <ChevronDownIcon className="size-3.5" />
    </>
  )
}

/**
 * The room Export's button takes, with nothing in it to see, reach or read. The top bar keeps it
 * in Design, so the mode switch beside it stays where it is when Print brings Export in. It
 * does none of what Export does, so Design pays nothing for it.
 */
export function ExportPlace(): React.JSX.Element {
  return (
    <div aria-hidden inert className={cn(BUTTON, 'invisible')}>
      <ButtonFace />
    </div>
  )
}

/**
 * Export in the top bar, in Print: what to export, and the two formats. With nothing to export
 * the button is not dimmed, since nothing in Print would turn it back on: it opens and says
 * what is needed, and nothing else. A format that can't run yet is dimmed, and the one line under
 * the two says what turns them back on. While the model is being built or an export runs they
 * are busy, not dimmed: nothing the person does turns them back on, so the line is progress, and
 * no reason of theirs. An export closes the popover as it starts, so its start is said in a
 * status region that is always there. Opened while it waits, the popover is described by its
 * progress line, which is read with its name: a line that comes onto the page already filled is
 * not announced by itself.
 *
 * An export from the File menu that waits for the model (`useRequestExport`) turns the button's
 * icon. It starts here once the model is built. With something in its way it is dropped, and the
 * popover opens to say what.
 */
export default function ExportMenu({ className }: { className?: string }): React.JSX.Element {
  const [open, setOpen] = useExportMenuOpen()
  const bakeStatus = useProject((s) => s.bakeStatus)
  const bakeReasons = useProject((s) => s.bakeReasons)
  const exporting = useExporting()
  const waiting = useWaitingExport()
  const { items, chosen, files, setFiles, view, plates, canExport, exportAs } = useExport()
  const { baseUnit } = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const problems = buildProblems(chosen, baseUnit, bakeStatus, bakeReasons)
  const noun = itemNoun(items, 1)
  const noteId = useId()
  const progressId = useId()
  const emptyId = useId()
  // The popover was opened during this export, and said so itself. Closed again, the region
  // outside it stays empty: filled a second time, it would announce a start that didn't happen.
  const [saidInPopover, setSaidInPopover] = useState(false)
  if (exporting && open && !saidInPopover) setSaidInPopover(true)
  if (!exporting && saidInPopover) setSaidInPopover(false)
  const empty = items.length === 0
  // What turns the formats back on, about the two of them. Null with nothing in their way but
  // an export that is running or a model that is still being built: see `progress`.
  const why =
    chosen.length === 0
      ? `Check ${noun === 'item' ? 'an' : 'a'} ${noun} to export it.`
      : files === 'perPlate' && !plates
        ? 'Choose a printer to export a file per plate.'
        : problems.length > 0
          ? problems.join(' ')
          : plates?.plates.length === 0
            ? `No checked ${noun} fits on a plate.`
            : null
  // What they wait for, when it is nothing the person can do.
  const progress = canExport || why !== null ? null : exporting ? EXPORTING_TEXT : BUILDING_TEXT

  // In a timer, so that an edit made in the same moment as the request has taken the last build's
  // status away: that is another effect, and can come after this one.
  useEffect(() => {
    if (!waiting || progress) return
    const timer = setTimeout(() => {
      dropWaitingExport()
      // Open, it closes, as it does for its own buttons.
      setOpen(!canExport)
      if (canExport) void exportAs(waiting)
    })
    return () => clearTimeout(timer)
  })

  const run = (format: ExportFormat): void => {
    setOpen(false)
    void exportAs(format)
  }

  return (
    <>
      {/* Always here and never drawn, so that an export's start is announced. The popover's own
          line is on the page already filled when the popover is opened again, and says it then. */}
      <p role="status" className="sr-only">
        {exporting && !open && !saidInPopover && EXPORTING_TEXT}
        {waiting && !exporting && !open && BUILDING_TEXT}
      </p>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" className={cn(BUTTON, className)}>
            <ButtonFace waiting={waiting !== null} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label={COMMAND_NAMES.export}
          // It can open by itself, to say what is in the way of an export from the File menu.
          aria-describedby={empty ? emptyId : progress ? progressId : why ? noteId : undefined}
          className="w-84 space-y-2 p-3"
          // As the popover does for the presses outside it that it hears itself.
          onCloseAutoFocus={(e) => {
            if (exportMenuPressedAway()) e.preventDefault()
          }}
        >
          {empty ? (
            <p id={emptyId} className="text-xs text-zinc-600 dark:text-zinc-400">
              Nothing to export. Add a bin or baseplate in Design.
            </p>
          ) : (
            <>
              {(items.length > 1 || files === 'perPlate') && (
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {chosen.length} of {items.length} {itemNoun(items)}
                  {plates && `, ${platesCount(plates)}`}
                </p>
              )}
              {items.length > 1 && view === 'layout' && (
                <ToggleGroup
                  type="single"
                  aria-label="Files to export"
                  className="flex w-full"
                  value={files}
                  onValueChange={(value) => {
                    if (value === 'one' || value === 'perItem' || value === 'perPlate')
                      setFiles(value)
                  }}
                >
                  <ToggleGroupItem value="one" className="flex-1 justify-center">
                    One file
                  </ToggleGroupItem>
                  <ToggleGroupItem value="perItem" className="flex-1 justify-center">
                    File per {noun}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="perPlate" className="flex-1 justify-center">
                    File per plate
                  </ToggleGroupItem>
                </ToggleGroup>
              )}
              {plates && <NotOnPlates plan={plates} inExport />}
              {files === 'one' && hasBinsInPlace(chosen) && (
                <p className="text-[10px] text-amber-700 dark:text-amber-500">
                  {BINS_IN_PLACE_TEXT}
                </p>
              )}
              {FORMATS.map(({ format, variant, command }) =>
                progress ? (
                  <Button key={format} variant={variant} className="w-full" disabled>
                    {COMMAND_NAMES[command]}
                  </Button>
                ) : (
                  <ReasonedButton
                    key={format}
                    variant={variant}
                    className="w-full"
                    reasonId={canExport ? null : noteId}
                    onClick={() => run(format)}
                  >
                    {COMMAND_NAMES[command]}
                  </ReasonedButton>
                )
              )}
              {progress && (
                <p
                  id={progressId}
                  role="status"
                  className="flex items-center gap-1.5 text-[10px] text-zinc-500"
                >
                  <LoaderCircleIcon className="size-3 animate-spin" aria-hidden />
                  {progress}
                </p>
              )}
              {why && !canExport && (
                <p id={noteId} className="text-[10px] text-zinc-500">
                  {why}
                </p>
              )}
            </>
          )}
        </PopoverContent>
      </Popover>
    </>
  )
}
