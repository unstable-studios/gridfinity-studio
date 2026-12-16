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
import { PatternNote, PatternSettingsFields } from './PatternFields'

/**
 * The Pattern dialog (spec 015): counts and spacing along X and Y for the item Pattern was
 * chosen for. The canvas shows the pattern while it is open, without recording it. Create
 * adds it as one undo step and selects it; Cancel leaves the layout and the history as they
 * were. Mount once.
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

/** The app's file and settings shortcuts, with Cmd or Ctrl. */
const FILE_KEYS = new Set(['KeyS', 'KeyO', 'KeyN', 'Comma'])

/** Whether a key press belongs to a text field being typed in. */
function inField(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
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

  // With the dialog open, the canvas behind it is out of reach: no undo, save or delete
  // while the preview is drawn. A field being typed in keeps its keys, all but the app's
  // file shortcuts, which would save or drop the preview.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey
      if (inField(e.target)) {
        if (mod && FILE_KEYS.has(e.code)) e.stopPropagation()
        return
      }
      if (mod || e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const create = (): void => {
    if (problem) return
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
        <div role="status">{problem && <PatternNote id={hintId} text={problem} />}</div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          // Stays in the tab order while it can't run, so the hint can be found.
          className="aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
          aria-disabled={problem ? true : undefined}
          aria-describedby={problem ? hintId : undefined}
          onClick={create}
        >
          Create
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
