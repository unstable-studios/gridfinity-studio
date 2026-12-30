import { Fragment, useRef } from 'react'
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useEditCommands } from '@/hooks/useEditCommands'
import { useGroupCommands } from '@/hooks/useGroupCommands'
import { useJoinCommand } from '@/hooks/useJoinBins'
import { openPocketLibrary } from '@/hooks/usePocketLibrary'
import ReasonedMenuItem from './ReasonedMenuItem'
import { useProject } from '@/hooks/useProject'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { arrangeCommands, canRun, runArrangeCommand } from '@/lib/arrange-commands'
import { binFromDrag, binOverlaps } from '@/lib/draw-bin'
import type { Point } from '@/lib/draw-box'
import { menuTarget, placeBeside } from '@/lib/menu-target'
import { addBin } from '@/lib/new-bin'
import { planWrapSelection, shapesInBins, wrapSelection } from '@/lib/wrap-in-bins'
import { notifyBinTooLarge, notifyShapesMovedForBins } from '@/lib/project-notices'
import { overBinLimits } from '../../../shared/bin-limits'
import { updateBin } from '@/lib/bin-update'
import {
  binsMissed,
  depthChoices,
  LANDS_OUTSIDE_TEXT,
  moveIntoBin,
  sizeSteps,
  takeOutOfBins
} from '@/lib/menu-actions'
import { shapeAutoDepth, withPocketDepth } from '@/lib/pocket-depth'
import { storedName } from '@/lib/item-name'
import { useAppMode } from '@/hooks/useAppMode'
import { useWorkingOnBaseplates } from '@/hooks/useBaseplateWork'
import { exportOnly } from '@/hooks/useExport'
import { isBinGroup, isDivider } from '@/layout-engine/types'
import { canHold, canHoldPockets } from '@/layout-engine/bin-contents'
import { wholeBlocks } from '@/layout-engine/item-blocks'
import { DEFAULT_GRIDFINITY_CONFIG, newBinDefaults } from '../../../shared/types/project'
import { COMMAND_NAMES, MENU_NAMES } from '../../../shared/names'

interface EditContextMenuProps {
  /** One element. A right-click anywhere on it opens the menu. */
  children: React.ReactElement
  /** Leave right-clicks alone, as while a drawing tool is in use. */
  disabled?: boolean
  /**
   * Where on the canvas the right-click was, in world units. Given by the canvas only: the
   * left panel's lists have no place to add a bin at.
   */
  canvasPoint?: Point | null
  /**
   * Called once the menu has closed, before the keyboard goes back to where the menu was opened
   * from. That does nothing when what it was opened from is gone, as a row is after Delete:
   * `preventDefault` on the event, and put the keyboard somewhere else.
   */
  onCloseAutoFocus?: (e: Event) => void
}

/**
 * The right-click menu for bins and shapes, on the canvas and in the left panel's lists. It acts
 * on the selection, so whatever it wraps selects the item under the pointer before it opens,
 * and what it offers depends on that: a bin, shapes, or empty canvas. In baseplate mode it is
 * for baseplates instead.
 */
export default function EditContextMenu({
  children,
  disabled = false,
  canvasPoint,
  onCloseAutoFocus
}: EditContextMenuProps): React.JSX.Element {
  // Rename puts the keyboard in a text field. The closing menu would take it straight back,
  // so the rename starts once the menu has closed.
  const afterClose = useRef<(() => void) | null>(null)
  const Items = useWorkingOnBaseplates() ? BaseplateMenuItems : MenuItems

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={disabled}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        // No closing animation: while it played, the menu still took keys and clicks, so a
        // quick second click ran an item twice.
        className="min-w-44 data-[state=closed]:animate-none"
        onCloseAutoFocus={(e) => {
          onCloseAutoFocus?.(e)
          const run = afterClose.current
          afterClose.current = null
          if (!run) return
          // Otherwise the keyboard goes back to where the menu was opened from.
          e.preventDefault()
          run()
        }}
      >
        <Items
          canvasPoint={canvasPoint}
          afterClose={(run) => {
            afterClose.current = run
          }}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

interface MenuItemsProps {
  canvasPoint?: Point | null
  /**
   * Run something once the menu has closed, in place of the keyboard going back to where
   * the menu was opened from. For what puts the keyboard somewhere itself, or opens
   * something that would close again when the keyboard moved.
   */
  afterClose: (run: () => void) => void
}

/** The items in baseplate mode (spec 014). */
function BaseplateMenuItems({ canvasPoint, afterClose }: MenuItemsProps): React.JSX.Element {
  const edit = useEditCommands()
  const engine = useLayoutEngine()

  return (
    <>
      {canvasPoint && !edit.canCopy && (
        <>
          <ContextMenuItem
            disabled={!edit.canPaste || !edit.canPasteAt(canvasPoint)}
            onSelect={() => edit.pasteAt(canvasPoint)}
          >
            {COMMAND_NAMES.pasteHere}
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}
      {edit.canCopy && (
        <>
          <ContextMenuItem disabled={!edit.canRename} onSelect={() => afterClose(edit.rename)}>
            {COMMAND_NAMES.rename}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={edit.cut}>{COMMAND_NAMES.cut}</ContextMenuItem>
          <ContextMenuItem onSelect={edit.copy}>{COMMAND_NAMES.copy}</ContextMenuItem>
        </>
      )}
      <ContextMenuItem disabled={!edit.canPaste} onSelect={edit.paste}>
        {COMMAND_NAMES.paste}
      </ContextMenuItem>
      {edit.canCopy && (
        <ContextMenuItem onSelect={edit.duplicate}>{COMMAND_NAMES.duplicate}</ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem disabled={!edit.canSelectAll} onSelect={edit.selectAll}>
        {COMMAND_NAMES.selectAll}
      </ContextMenuItem>
      {canvasPoint && !edit.canCopy && (
        <ContextMenuItem onSelect={() => engine?.resetView()}>
          {COMMAND_NAMES.resetView}
        </ContextMenuItem>
      )}
      {edit.canRemove && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={edit.remove}>
            {COMMAND_NAMES.delete}
          </ContextMenuItem>
        </>
      )}
    </>
  )
}

/**
 * The items, for what is selected now. Its own component so that it exists only while the
 * menu is open: it measures the layout, which must not happen on every pan and zoom.
 */
function MenuItems({ canvasPoint, afterClose }: MenuItemsProps): React.JSX.Element {
  const edit = useEditCommands()
  const joinCommand = useJoinCommand()
  const grouping = useGroupCommands()
  const engine = useLayoutEngine()
  const { selectedIds } = useEngineState()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const { setMode, setActiveTool } = useAppMode()

  const groups = engine?.getAllGroups() ?? []
  const target = menuTarget(groups, selectedIds)
  const hasSelection = target.kind !== 'none'
  const arrange =
    engine && (target.kind === 'shapes' || target.kind === 'bin')
      ? arrangeTarget(engine, selectedIds, gridfinity.tolerance)
      : null
  const arrangeOffered = arrangeCommands(arrange).filter((c) => c.offered)

  // On empty canvas: a 1×1 bin in the grid square under the pointer, if it is free.
  const grid = engine?.getGridConfig()
  const cell = grid?.size ?? gridfinity.baseUnit
  const binHere =
    target.kind === 'none' && canvasPoint
      ? binFromDrag(canvasPoint, canvasPoint, cell, grid?.origin)
      : null
  // Beside a bin: an empty one the same size and height.
  const overLimit = target.kind === 'bin' && overBinLimits(target.bin.metadata)
  const beside =
    target.kind === 'bin' && !overLimit && grid ? placeBeside(target.bin, groups, grid) : null

  // Pockets: the selected shapes that are in a bin, each with its bin and how deep that
  // bin lets a pocket go. A divider is not a pocket, and is never taken out of its bin.
  const bins = groups.filter(isBinGroup)
  const pockets =
    engine && target.kind === 'shapes'
      ? selectedIds.flatMap((id) => {
          const shape = engine.getShape(id)
          const bin = bins.find((candidate) => candidate.id === shape?.groupId)
          if (!shape || !bin || isDivider(shape)) return []
          const maxDepth = shapeAutoDepth(bin, shape, gridfinity)
          return [{ shape, bin, maxDepth }]
        })
      : []
  // The depths are named with their millimeters when every pocket would get the same ones.
  const sameDepths = new Set(pockets.map((pocket) => pocket.maxDepth)).size === 1
  const depths = pockets.length > 0 ? depthChoices(pockets[0].maxDepth) : []
  const setDepth = (choice: number): void => {
    engine?.batch(() => {
      for (const { shape, maxDepth } of pockets) {
        const { depth } = depthChoices(maxDepth)[choice]
        engine.updateShape(shape.id, { metadata: withPocketDepth(shape.metadata, depth) })
      }
    })
  }

  // What moves to a bin or out of one: the whole of each group with a member selected.
  const blocks = engine && target.kind === 'shapes' ? wholeBlocks(engine, selectedIds) : []
  const movingIds = blocks.flatMap(({ shapeIds }) => shapeIds)
  const selectedShapes = movingIds.flatMap((id) => engine?.getShape(id) ?? [])
  const leaving = blocks.filter(({ shapeIds }) =>
    shapeIds.some((id) => {
      const shape = engine?.getShape(id)
      return shape && shape.groupId !== null && !isDivider(shape)
    })
  )
  // A bin all of them are already in is not somewhere to move them to.
  const homes = new Set(selectedShapes.map((shape) => shape.groupId))
  const [onlyHome] = homes
  const home =
    selectedShapes.length > 0 && selectedShapes.length === movingIds.length && homes.size === 1
      ? onlyHome
      : null
  // Only a bin that can hold all of them is offered: a solid bin for pockets, a
  // hollow one for dividers.
  const otherBins =
    target.kind === 'shapes'
      ? bins.filter(
          (bin) => bin.id !== home && selectedShapes.every((shape) => canHold(bin, shape))
        )
      : []
  const missed = engine
    ? binsMissed(engine, blocks, otherBins, gridfinity.tolerance)
    : new Set<string>()
  // Loose shapes among the selection go in new bins: one per cluster of shapes near each other.
  const wrapPlan =
    engine && target.kind === 'shapes' ? planWrapSelection(engine, selectedIds, gridfinity) : null
  const wrapCount = wrapPlan?.bins.length ?? 0

  return (
    <>
      {binHere && (
        <>
          <ContextMenuItem
            disabled={!engine || binOverlaps(groups, binHere)}
            onSelect={() => {
              // Like a bin drawn with the Bin tool, it takes in a loose shape it lands on.
              if (engine) {
                addBin(engine, binHere, cell, newBinDefaults(gridfinity), { adoptShapes: true })
              }
            }}
          >
            {COMMAND_NAMES.addBinHere}
          </ContextMenuItem>
          <ContextMenuItem
            disabled={!canvasPoint || !edit.canPaste || !edit.canPasteAt(canvasPoint)}
            onSelect={() => {
              if (canvasPoint) edit.pasteAt(canvasPoint)
            }}
          >
            {COMMAND_NAMES.pasteHere}
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}

      {hasSelection && (
        <ContextMenuItem disabled={!edit.canRename} onSelect={() => afterClose(edit.rename)}>
          {COMMAND_NAMES.rename}
        </ContextMenuItem>
      )}
      {edit.offersPattern && (
        <ReasonedMenuItem
          as={ContextMenuItem}
          label={COMMAND_NAMES.pattern}
          disabled={!edit.canPattern}
          reason={edit.patternReason}
          // The dialog takes the keyboard, so it opens once the menu has closed.
          onSelect={() => afterClose(edit.pattern)}
        />
      )}
      {edit.offersUnlock && (
        <ReasonedMenuItem
          as={ContextMenuItem}
          label={COMMAND_NAMES.unlockPattern}
          disabled={edit.unlockReason !== null}
          reason={edit.unlockReason}
          onSelect={edit.unlock}
        />
      )}

      {grouping.offersGroup && (
        <ReasonedMenuItem
          as={ContextMenuItem}
          label={COMMAND_NAMES.group}
          disabled={!grouping.canGroup}
          reason={grouping.groupReason}
          onSelect={grouping.group}
        />
      )}
      {grouping.canUngroup && (
        <ContextMenuItem onSelect={grouping.ungroup}>{COMMAND_NAMES.ungroup}</ContextMenuItem>
      )}

      {target.kind === 'bin' && (
        <>
          <ContextMenuCheckboxItem
            checked={target.bin.metadata.hasLip}
            onCheckedChange={(checked) => {
              engine?.updateGroup(target.bin.id, {
                metadata: { ...target.bin.metadata, hasLip: checked === true }
              })
            }}
          >
            {COMMAND_NAMES.stackingLip}
          </ContextMenuCheckboxItem>
          <ReasonedMenuItem
            as={ContextMenuItem}
            label={COMMAND_NAMES.addBinBeside}
            disabled={!engine || !beside}
            reason={overLimit ? 'This bin is over the size limit' : null}
            onSelect={() => {
              if (!engine || !beside) return
              const { heightUnits, hasLip } = target.bin.metadata
              addBin(engine, beside, cell, { heightUnits, hasLip }, { adoptShapes: true })
            }}
          />
          {canHoldPockets(target.bin) && (
            <ContextMenuItem onSelect={() => afterClose(openPocketLibrary)}>
              {COMMAND_NAMES.addPocketFromLibrary}
            </ContextMenuItem>
          )}
          <ContextMenuSub>
            <ContextMenuSubTrigger>{COMMAND_NAMES.size}</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {sizeSteps(target.bin.metadata).map(({ label, patch, enabled }) => (
                <ContextMenuItem
                  key={label}
                  disabled={!engine || !enabled}
                  onSelect={() => {
                    if (engine) updateBin(engine, target.bin.id, patch, cell)
                  }}
                >
                  {label}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuItem
            onSelect={() => {
              const binId = target.bin.id
              // Preview opens with only this bin checked and Export showing. After the menu
              // has closed, or the keyboard going back to the canvas would close Export.
              afterClose(() => {
                exportOnly(binId)
                setMode('review')
                setActiveTool(null)
              })
            }}
          >
            {COMMAND_NAMES.exportThisBin}
          </ContextMenuItem>
        </>
      )}

      {pockets.length > 0 && (
        <ContextMenuSub>
          <ContextMenuSubTrigger>{COMMAND_NAMES.depth}</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {depths.map(({ label }, choice) => (
              <ContextMenuItem key={label} onSelect={() => setDepth(choice)}>
                {sameDepths ? label : label.replace(/ \(.*\)$/, '')}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}

      {engine && otherBins.length > 0 && (
        <ContextMenuSub>
          <ContextMenuSubTrigger>{COMMAND_NAMES.moveToBin}</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {otherBins.map((bin) => (
              <ReasonedMenuItem
                key={bin.id}
                as={ContextMenuItem}
                label={storedName(bin.metadata) ?? 'Bin'}
                disabled={missed.has(bin.id)}
                reason={missed.has(bin.id) ? LANDS_OUTSIDE_TEXT : null}
                onSelect={() => moveIntoBin(engine, blocks, bin, gridfinity.tolerance)}
              />
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}

      {engine && leaving.length > 0 && (
        <ContextMenuItem onSelect={() => takeOutOfBins(engine, leaving, bins)}>
          {COMMAND_NAMES.takeOutOfBin}
        </ContextMenuItem>
      )}

      {engine && wrapPlan && (
        <ContextMenuItem
          onSelect={() => {
            const plan = wrapSelection(engine, selectedIds, gridfinity)
            if (!plan) return
            const moved = shapesInBins(
              plan,
              plan.bins.filter((bin) => bin.dx !== 0 || bin.dy !== 0)
            )
            if (moved > 0) notifyShapesMovedForBins(moved)
            const all = plan.blocks.reduce((sum, { shapeIds }) => sum + shapeIds.length, 0)
            const left = all - shapesInBins(plan, plan.bins)
            if (left > 0) notifyBinTooLarge(left)
          }}
        >
          {wrapCount <= 1 ? COMMAND_NAMES.putInBin : `Put in ${wrapCount} bins`}
        </ContextMenuItem>
      )}

      {joinCommand.canJoin && (
        <ContextMenuItem onSelect={() => afterClose(() => joinCommand.join())}>
          {COMMAND_NAMES.joinBins}
        </ContextMenuItem>
      )}

      {engine && arrange && (
        <ContextMenuSub>
          <ContextMenuSubTrigger>{MENU_NAMES.arrange}</ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-52">
            {arrangeOffered.map((command, place) => (
              <Fragment key={command.id}>
                {place > 0 && command.action.type !== arrangeOffered[place - 1].action.type && (
                  <ContextMenuSeparator />
                )}
                <ContextMenuItem
                  disabled={!canRun(command)}
                  onSelect={() =>
                    runArrangeCommand(engine, selectedIds, command.id, gridfinity.tolerance)
                  }
                >
                  <command.icon aria-hidden />
                  {command.label}
                </ContextMenuItem>
              </Fragment>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}

      {hasSelection && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={edit.cut}>{COMMAND_NAMES.cut}</ContextMenuItem>
          <ContextMenuItem onSelect={edit.copy}>{COMMAND_NAMES.copy}</ContextMenuItem>
        </>
      )}
      <ContextMenuItem disabled={!edit.canPaste} onSelect={edit.paste}>
        {COMMAND_NAMES.paste}
      </ContextMenuItem>
      {hasSelection && (
        <ContextMenuItem onSelect={edit.duplicate}>{COMMAND_NAMES.duplicate}</ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem disabled={!edit.canSelectAll} onSelect={edit.selectAll}>
        {COMMAND_NAMES.selectAll}
      </ContextMenuItem>
      {canvasPoint && !hasSelection && (
        <ContextMenuItem onSelect={() => engine?.resetView()}>
          {COMMAND_NAMES.resetView}
        </ContextMenuItem>
      )}
      {hasSelection && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={edit.remove}>
            {COMMAND_NAMES.delete}
          </ContextMenuItem>
        </>
      )}
    </>
  )
}
