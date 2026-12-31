import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useLayoutEngine } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutPattern } from '@/layout-engine/types'
import { usePatternDialog } from '@/hooks/useEditCommands'
import { axesFromSettings, defaultPatternSettings, sourceExtent } from '@/lib/pattern-settings'
import {
  cancelPatternPreview,
  createPattern,
  engineExpandOptions,
  enginePatternLayout,
  patternProblem,
  showPatternPreview
} from '@/lib/pattern-edits'
import { PatternSettingsFields } from './PatternFields'
import { WarningNote } from './WarningNote'
import { holdFileKeys } from '@/lib/file-keys'

/**
 * The Pattern dialog (spec 015): counts and spacing along X and Y for the item Pattern was
 * chosen for. The canvas shows the pattern while it is open, without recording it. Create
 * adds it as one undo step and selects it; Cancel leaves the layout and the history as they
 * were. Create is never dimmed: a pattern that can't be made says why under the fields as soon
 * as it is set, and a press then makes nothing and leaves the dialog open. Mount once.
 */
export default function PatternDialog(): React.JSX.Element {
  const sourceId = usePatternDialog((s) => s.sourceId)
  const engine = useLayoutEngine()
  const close = (): void => usePatternDialog.setState({ sourceId: null })
  const open = sourceId !== null && engine !== null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      {open && (
        <PatternDialogBody key={sourceId} engine={engine} sourceId={sourceId} onClose={close} />
      )}
    </Dialog>
  )
}

function PatternDialogBody({
  engine,
  sourceId,
  onClose
}: {
  engine: LayoutEngine
  sourceId: string
  onClose: () => void
}): React.JSX.Element {
  // Worked out once, when the dialog opens: the layout behind it doesn't change until it closes.
  const [opened] = useState(() => ({
    id: crypto.randomUUID(),
    selection: engine.getSelectedIds(),
    extent: sourceExtent(sourceId, enginePatternLayout(engine), engineExpandOptions(engine))
  }))
  const createdRef = useRef(false)
  const [settings, setSettings] = useState(() => defaultPatternSettings(opened.extent))
  const hintId = useId()
  const warning = useRef<HTMLDivElement>(null)

  const pattern: LayoutPattern = {
    id: opened.id,
    sourceId,
    groupId: null,
    axes: axesFromSettings(settings)
  }
  const problem = patternProblem(engine, pattern)

  // The canvas shows the pattern as it is set, without recording it.
  useEffect(() => {
    showPatternPreview(engine, opened.id, {
      id: opened.id,
      sourceId,
      groupId: null,
      axes: axesFromSettings(settings)
    })
  }, [engine, opened, sourceId, settings])

  // Closed without Create: the preview goes, and the selection is put back.
  useEffect(() => {
    const created = createdRef
    return () => {
      if (!created.current) cancelPatternPreview(engine, opened.id, opened.selection)
    }
  }, [engine, opened])

  // The canvas's own keys (undo, delete) stop at an open dialog (`reachesCanvas`). The app's
  // file shortcuts do not, and would save or drop the preview, so they stop here.
  useEffect(() => holdFileKeys(), [])

  const create = (): void => {
    // Never dimmed, as a form's own button. Pressed with a problem, it is answered with it.
    if (problem) {
      warning.current?.focus()
      return
    }
    createdRef.current = createPattern(engine, pattern)
    onClose()
  }

  return (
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
        <DialogTitle>Pattern</DialogTitle>
        <DialogDescription>X runs right and Y runs up.</DialogDescription>
      </DialogHeader>

      <div className="space-y-3 py-2 text-xs">
        <PatternSettingsFields settings={settings} extent={opened.extent} onChange={setSettings} />
        <div role="status">
          {problem && (
            <WarningNote id={hintId} answers={warning}>
              {problem}
            </WarningNote>
          )}
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button aria-describedby={problem ? hintId : undefined} onClick={create}>
          Create
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
