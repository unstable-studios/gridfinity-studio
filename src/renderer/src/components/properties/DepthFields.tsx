import { useId, useState } from 'react'
import { FieldNote } from '@/components/FieldNote'
import { WarningNote } from '@/components/WarningNote'
import { NumericInput } from '@/components/ui/numeric-input'
import { Switch } from '@/components/ui/switch'
import { useProject } from '@/hooks/useProject'
import { isBinGroup } from '@/layout-engine'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { hollowFloorZ } from '@/lib/hollow-room'
import { depthAdjuster, shapeAutoDepth, shapeRoom, storedPocketDepth } from '@/lib/pocket-depth'
import { storedPocketEdge } from '@/lib/pocket-edge'
import { FLOOR_ISSUES, floorFix, floorIssue, floorIssueText, TALLER } from '@/lib/pocket-floor'
import { autoPocketDepth } from '@/lib/pocket-holes'
import { DEPTH_NOTE, fieldReach, shared } from '@/lib/selection-fields'
import {
  computeDefaultPocketDepth,
  DEFAULT_GRIDFINITY_CONFIG
} from '../../../../shared/types/project'
import type { GridfinityConfig } from '../../../../shared/types/project'
import type { Bin } from './selection'
import { sentence } from '@/lib/sentence'

/** Depth threshold (mm) below the bin's max safe depth at which we warn. */
const DEPTH_WARN_MARGIN = 2

/**
 * Pocket depth. Auto cuts a pocket as deep as its bin allows (the interior cavity height);
 * switching it off lets the person set a depth, capped at that maximum, with a warning when
 * within DEPTH_WARN_MARGIN of it.
 *
 * Not shown for shapes in no bin: depth has no meaning for shapes that don't get baked. With
 * some of the selected shapes in no bin, it is shown disabled.
 */
export function DepthFields({
  engine,
  shapes,
  disabled,
  noteId
}: {
  engine: LayoutEngine
  shapes: LayoutShape[]
  disabled: boolean
  noteId: string
}): React.JSX.Element | null {
  // Subscribed, so the fields follow a change of unit height or holes.
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const config = (): GridfinityConfig =>
    useProject.getState().project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
  const maxDepth = (shape: LayoutShape): number => {
    const bin = shape.groupId ? engine.getGroup(shape.groupId) : undefined
    return bin && isBinGroup(bin)
      ? computeDefaultPocketDepth(bin.metadata.heightUnits, config().unitHeight)
      : 0
  }
  const autoDepth = (shape: LayoutShape): number => {
    const bin = shape.groupId ? engine.getGroup(shape.groupId) : undefined
    return bin && isBinGroup(bin) ? shapeAutoDepth(bin, shape, config()) : 0
  }
  const [depths] = useState(() => depthAdjuster(engine, maxDepth, autoDepth))
  const warningId = useId()

  const pockets = shapes.filter((shape) => {
    const bin = shape.groupId ? engine.getGroup(shape.groupId) : undefined
    return bin !== undefined && isBinGroup(bin)
  })
  const reach = fieldReach(pockets.length, shapes.length)
  if (reach === 'none') return null
  const off = disabled || reach === 'some'
  const depthNote = !disabled && reach === 'some'

  // A set depth is kept in a bin made lower, or moved to a lower one, and over a hole.
  const cuts = pockets.map((shape) => {
    const bin = engine.getGroup(shape.groupId!) as Bin
    const height = {
      heightUnits: bin.metadata.heightUnits,
      unitHeight: gridfinity.unitHeight,
      hasLip: bin.metadata.hasLip
    }
    const stored = storedPocketDepth(shape.metadata)
    // Which holes the pocket is over is worked out only when that can make a difference here.
    const highest = hollowFloorZ({ ...gridfinity, ...height })
    const least = autoPocketDepth(height, highest)
    const clear =
      floorIssue(height, stored ?? least, { floorZ: highest, opens: false }) === null &&
      (stored === null || stored < least - DEPTH_WARN_MARGIN)
    const room = clear ? null : shapeRoom(bin, shape, gridfinity)
    const auto = autoPocketDepth(height, room?.autoFloorZ ?? highest)
    const depth = stored ?? auto
    const edge = storedPocketEdge(shape.metadata) !== null
    const issue = room && floorIssue(height, depth, room.under, edge)
    const lowest = room?.autoFloorZ ?? highest
    const fix = issue && floorFix(height, lowest, edge)
    return { stored, auto, depth, issue, fix }
  })
  const auto = shared(cuts.map(({ stored }) => stored === null))
  const depth = shared(cuts.map((cut) => cut.depth))
  const ids = pockets.map((shape) => shape.id)
  const single = cuts.length === 1 ? cuts[0] : null
  const issue = FLOOR_ISSUES.find((each) => cuts.some((cut) => cut.issue === each))
  const canBeShallower = cuts.some((cut) => cut.issue === issue && cut.fix !== TALLER)
  const nearMax = cuts.some(
    (cut) => cut.stored !== null && cut.stored >= cut.auto - DEPTH_WARN_MARGIN
  )
  const warned = nearMax || Boolean(issue)
  const describedBy =
    [depthNote && noteId, warned && warningId].filter(Boolean).join(' ') || undefined

  return (
    <div className="space-y-1">
      {depthNote && <FieldNote id={noteId}>{DEPTH_NOTE}</FieldNote>}
      <div className="flex items-center justify-between">
        <span className="text-zinc-500">Depth</span>
        <label className="flex items-center gap-1 text-zinc-500 cursor-pointer">
          <span>Auto</span>
          {/* Some on Auto and some not: "Mixed", as a field whose items differ shows. */}
          {auto.mixed && <span className="text-zinc-400">Mixed</span>}
          <Switch
            disabled={off}
            aria-describedby={describedBy}
            // Some on Auto: switching it on puts every one on Auto.
            checked={auto.value && !auto.mixed}
            onCheckedChange={(checked) => depths.setAuto(ids, checked === true)}
          />
        </label>
      </div>
      {!auto.value && !auto.mixed && (
        <NumericInput
          suffix="mm"
          ariaLabel="Depth"
          describedBy={describedBy}
          value={depth.value}
          mixed={depth.mixed}
          disabled={off}
          step={0.5}
          fineStep={0.1}
          precision={1}
          min={0.1}
          max={single ? maxDepth(pockets[0]) : undefined}
          onChange={(v, how) => depths.adjust(ids, v, how)}
          onCommit={depths.commit}
        />
      )}
      {warned && (
        <WarningNote id={warningId}>
          {issue
            ? single
              ? `${sentence(floorIssueText(issue))} ${single.fix}`
              : `Some pockets ${floorIssueText(issue, 2)}. ${canBeShallower ? 'Make them shallower or' : 'Make'} their bin taller.`
            : single
              ? `Leaves a thin floor. Max ${single.auto.toFixed(1)} mm.`
              : 'Leaves a thin floor in some pockets.'}
        </WarningNote>
      )}
    </div>
  )
}
