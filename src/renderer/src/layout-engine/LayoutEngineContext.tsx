import { useContext, useEffect, useRef, useState } from 'react'
import { useTheme } from '@unstable-studios/ui'
import { resolveColors } from '@/lib/theme-config'
import {
  notifyBaseplateMoveRefused,
  notifyDividersRefused,
  notifyPocketLimit,
  notifyPocketsRefused
} from '@/lib/project-notices'
import { storedName } from '@/lib/item-name'
import { flushPendingCommits } from '@/lib/pending-commits'
import { useProject } from '@/hooks/useProject'
import { callOffDragOnCommand } from './call-off-drag'
import { createLayoutEngine } from './create-engine'
import type { LayoutEngine } from './interface'
import { LayoutEngineCtx } from './engine-context'
import { GestureRecognizer } from './gesture-recognizer'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import { DEFAULT_BASEPLATE_SETTINGS } from '../../../shared/baseplates'
import { WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'
import { isDivider } from './types'
import { isHollowBin } from './bin-contents'

export function LayoutEngineProvider({
  children
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [engine, setEngine] = useState<LayoutEngine | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const sidebarRef = useRef<HTMLDivElement>(null)
  const gestureRef = useRef<GestureRecognizer | null>(null)
  const { resolvedTheme } = useTheme()
  const unitHeight = useProject(
    (s) => s.project?.gridfinity.unitHeight ?? DEFAULT_GRIDFINITY_CONFIG.unitHeight
  )
  const tolerance = useProject(
    (s) => s.project?.gridfinity.tolerance ?? DEFAULT_GRIDFINITY_CONFIG.tolerance
  )
  const { moveContents } = useProject((s) => s.project?.baseplates ?? DEFAULT_BASEPLATE_SETTINGS)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const newEngine = createLayoutEngine()
    newEngine.mount(container)

    // Apply theme colors
    const colors = resolveColors(resolvedTheme)
    newEngine.setThemeColors({
      background: colors.layoutBg,
      grid: colors.layoutGrid,
      gridOrigin:
        resolvedTheme === 'light' ? 'rgba(100, 100, 120, 0.4)' : 'rgba(113, 113, 122, 0.35)'
    })

    // Sync unitHeight so depth-based shape opacity reflects the project config.
    newEngine.setUnitHeight(unitHeight)
    newEngine.setWallInset(tolerance + WALL_THICKNESS)

    // Derive sidebar inset from measured sidebar element, fallback to 0
    const sidebar = sidebarRef.current
    if (sidebar) {
      const rect = sidebar.getBoundingClientRect()
      const containerRect = container.getBoundingClientRect()
      newEngine.setViewportInsets({ left: rect.right - containerRect.left })
    }

    // Initialize or update GestureRecognizer
    if (!gestureRef.current) {
      gestureRef.current = new GestureRecognizer()
      gestureRef.current.attach(container)
    }
    gestureRef.current.setActionHandler(newEngine)

    setEngine(newEngine)

    return () => {
      // Dispose the recognizer first: cancelling an in-progress gesture
      // calls back into the engine.
      if (gestureRef.current) {
        gestureRef.current.dispose()
        gestureRef.current = null
      }
      newEngine.dispose()
      setEngine((prev) => (prev === newEngine ? null : prev))
    }
    // Mount once; theme and unit height are pushed by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => (engine ? callOffDragOnCommand(engine) : undefined), [engine])

  // Arrow-key steps in a field are recorded once the keys have been still for a moment. A press
  // on the canvas ends that first, or it would be recorded in the middle of the drag it can start.
  useEffect(() => {
    const container = containerRef.current
    container?.addEventListener('pointerdown', flushPendingCommits, true)
    return () => container?.removeEventListener('pointerdown', flushPendingCommits, true)
  }, [])

  // Re-measure sidebar inset when it resizes
  useEffect(() => {
    const sidebar = sidebarRef.current
    const container = containerRef.current
    if (!sidebar || !container || !engine) return

    const observer = new ResizeObserver(() => {
      const rect = sidebar.getBoundingClientRect()
      const containerRect = container.getBoundingClientRect()
      engine.setViewportInsets({ left: rect.right - containerRect.left })
    })
    observer.observe(sidebar)
    return () => observer.disconnect()
  }, [engine])

  // Update theme colors when theme changes
  useEffect(() => {
    if (!engine) return
    const colors = resolveColors(resolvedTheme)
    engine.setThemeColors({
      background: colors.layoutBg,
      grid: colors.layoutGrid,
      gridOrigin:
        resolvedTheme === 'light' ? 'rgba(100, 100, 120, 0.4)' : 'rgba(113, 113, 122, 0.35)'
    })
  }, [resolvedTheme, engine])

  // Shapes kept out of a bin: the notice says whether they were not moved or not added.
  useEffect(() => {
    if (!engine) return
    return engine.on('shapesRefused', ({ groupId, shapeIds, moved }) => {
      const shape = engine.getShape(shapeIds[0])
      if (groupId === null || (shape && isDivider(shape))) {
        notifyDividersRefused(moved, engine.getAllGroups().some(isHollowBin))
        return
      }
      notifyPocketsRefused(storedName(engine.getGroup(groupId)?.metadata) ?? 'the bin', moved)
    })
  }, [engine])

  useEffect(
    () =>
      engine?.on('pocketLimitRefused', ({ max, moved }) =>
        notifyPocketLimit(max, moved ? 'moved' : 'added')
      ),
    [engine]
  )

  useEffect(
    () =>
      engine?.on('baseplateMoveRefused', ({ groupIds }) =>
        notifyBaseplateMoveRefused(groupIds.map((id) => storedName(engine.getGroup(id)?.metadata)))
      ),
    [engine]
  )

  useEffect(() => {
    engine?.setMoveContents(moveContents)
  }, [moveContents, engine])

  // Push unitHeight changes (rare — only when the user changes Gridfinity
  // preset/config) into the engine so depth-based opacity stays accurate.
  useEffect(() => {
    engine?.setUnitHeight(unitHeight)
  }, [unitHeight, engine])

  // Dividers snap to the inside of a bin's walls, which the gap around a bin moves.
  useEffect(() => {
    engine?.setWallInset(tolerance + WALL_THICKNESS)
  }, [tolerance, engine])

  return (
    <LayoutEngineCtx.Provider
      value={{
        engine,
        containerRef,
        sidebarRef,
        gestureRef
      }}
    >
      {children}
    </LayoutEngineCtx.Provider>
  )
}

/**
 * Renders the canvas mount point. Place this inside the area where you want
 * the engine canvas to appear (e.g. the Viewport component).
 */
export function LayoutEngineCanvas(): React.JSX.Element {
  const { containerRef } = useContext(LayoutEngineCtx)
  return <div ref={containerRef} className="absolute inset-0" />
}
