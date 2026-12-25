import { ChevronDownIcon, DownloadIcon } from 'lucide-react'
import { Button } from '@unstable-studios/ui'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  exportMenuPressedAway,
  useExport,
  useExporting,
  useExportMenuOpen
} from '@/hooks/useExport'
import { useProject } from '@/hooks/useProject'
import { cannotBuildText } from '@/lib/build-limit'
import { hasBinsInPlace, itemNoun } from '@/lib/export-items'
import { NO_BED_TEXT, platesCount } from '@/lib/print-plates'
import { BINS_IN_PLACE_TEXT } from '@/lib/project-notices'
import { cn } from '@/lib/utils'
import { NotOnPlates } from './PlatesPanel'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import type { ExportFormat } from '../../../shared/types/export'

/** Export in the top bar, in Preview: what to export, and the two formats. */
export default function ExportMenu({ className }: { className?: string }): React.JSX.Element {
  const [open, setOpen] = useExportMenuOpen()
  const bakeStatus = useProject((s) => s.bakeStatus)
  const bakeReasons = useProject((s) => s.bakeReasons)
  const exporting = useExporting()
  const { items, chosen, files, setFiles, view, plates, canExport, exportAs } = useExport()
  const anyError = chosen.some(({ id }) => bakeStatus.get(id) === 'error')
  const { baseUnit } = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const noun = itemNoun(items, 1)

  const run = (format: ExportFormat): void => {
    setOpen(false)
    void exportAs(format)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={items.length === 0}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition select-none outline-none enabled:hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:opacity-50 dark:focus-visible:ring-offset-zinc-950',
            className
          )}
        >
          <DownloadIcon className="size-3.5" />
          Export
          <ChevronDownIcon className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Export"
        className="w-84 space-y-2 p-3"
        // As the popover does for the presses outside it that it hears itself.
        onCloseAutoFocus={(e) => {
          if (exportMenuPressedAway()) e.preventDefault()
        }}
      >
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
              if (value === 'one' || value === 'perItem' || value === 'perPlate') setFiles(value)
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
        {plates && <NotOnPlates plan={plates} />}
        {files === 'one' && hasBinsInPlace(chosen) && (
          <p className="text-[10px] text-amber-700 dark:text-amber-500">{BINS_IN_PLACE_TEXT}</p>
        )}
        <Button
          variant="default"
          className="w-full"
          disabled={!canExport}
          onClick={() => run('3mf')}
        >
          Export 3MF…
        </Button>
        <Button
          variant="outline"
          className="w-full"
          disabled={!canExport}
          onClick={() => run('stl')}
        >
          Export STL…
        </Button>
        {!canExport && items.length > 0 && (
          <p className="text-[10px] text-zinc-500">
            {chosen.length === 0
              ? `Check ${noun === 'item' ? 'an' : 'a'} ${noun} to export it.`
              : files === 'perPlate' && !plates
                ? NO_BED_TEXT
                : anyError
                  ? (cannotBuildText(chosen, baseUnit) ??
                    chosen.map(({ id }) => bakeReasons.get(id)).find(Boolean) ??
                    `Couldn’t build one or more ${itemNoun(items, 2)}.`)
                  : plates?.plates.length === 0
                    ? `No checked ${noun} fits on a plate.`
                    : exporting
                      ? 'Exporting…'
                      : 'Building the model…'}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
