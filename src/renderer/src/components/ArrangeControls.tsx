import { useId, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import type { LayoutEngine } from '@/layout-engine'
import type { ArrangeTarget } from '@/layout-engine/arrange-target'
import { arrangeCommands, canRun, runArrangeCommand } from '@/lib/arrange-commands'
import type { ArrangeCommand } from '@/lib/arrange-commands'
import { MOD_KEY } from '@/lib/platform'
import { arrangeBinPockets } from '@/lib/arrange-pockets'
import { notifyPocketsLeftOut } from '@/lib/project-notices'
import { Checkbox } from '@/components/ui/checkbox'

/** Align and distribute buttons for the current selection. `target` decides which show. */
export default function ArrangeControls({
  engine,
  selectedIds,
  target,
  tolerance
}: {
  engine: LayoutEngine
  selectedIds: string[]
  target: ArrangeTarget
  /** The project's tolerance, as `target` was measured with. */
  tolerance: number
}): React.JSX.Element {
  const offered = arrangeCommands(target).filter((c) => c.offered)
  const align = offered.filter((c) => c.action.type === 'align')
  const distribute = offered.filter((c) => c.action.type === 'distribute')
  const reasons = [...new Set(offered.flatMap((c) => c.disabledReason ?? []))]
  const reasonId = useId()
  const [allowRotation, setAllowRotation] = useState(false)

  const arrangeRows = (): void => {
    const result = arrangeBinPockets(engine, selectedIds[0], allowRotation, tolerance)
    if (result && result.left.length > 0) notifyPocketsLeftOut(result.left, allowRotation)
  }

  const button = (command: ArrangeCommand): React.JSX.Element => {
    const enabled = canRun(command)
    const shortcut = `${MOD_KEY}+Shift+${command.keyLabel}`
    return (
      <Button
        key={command.id}
        variant="outline"
        size="icon-sm"
        // Disabled buttons stay in the tab order, so the reason can be found.
        className="w-full aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
        aria-label={command.label}
        aria-disabled={enabled ? undefined : true}
        aria-describedby={command.disabledReason ? reasonId : undefined}
        title={command.disabledReason ?? `${command.label} (${shortcut})`}
        onClick={() => {
          if (enabled) runArrangeCommand(engine, selectedIds, command.id, tolerance)
        }}
      >
        <command.icon aria-hidden />
      </Button>
    )
  }

  return (
    <div className="space-y-1.5">
      <div role="group" aria-label="Align" className="grid grid-cols-6 gap-1">
        {align.map(button)}
      </div>
      {distribute.length > 0 && (
        <div role="group" aria-label="Distribute" className="grid grid-cols-6 gap-1">
          {distribute.map(button)}
        </div>
      )}
      {reasons.length > 0 && (
        <p id={reasonId} className="text-[11px] text-zinc-500">
          {reasons.join(' ')}
        </p>
      )}
      {target.kind === 'shapes' && !target.canDistribute && (
        <p className="text-[11px] text-zinc-500">Select 3 or more to distribute.</p>
      )}
      {target.kind === 'binPockets' && !target.canDistribute && (
        <p className="text-[11px] text-zinc-500">Add 2 or more pockets to distribute.</p>
      )}
      {target.kind === 'binPockets' && (
        <div role="group" aria-label="Rows" className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="flex-1 text-xs" onClick={arrangeRows}>
            Arrange in rows
          </Button>
          <label className="flex select-none items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-300">
            <Checkbox
              checked={allowRotation}
              onCheckedChange={(checked) => setAllowRotation(checked === true)}
            />
            Allow rotation
          </label>
        </div>
      )}
    </div>
  )
}
