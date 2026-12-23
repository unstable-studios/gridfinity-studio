import { useCallback, useEffect, useRef } from 'react'
import { useLayoutEngineContext } from '@/layout-engine'
import { importSvg } from '@/lib/import-svg'
import { notifySvgNotRead } from '@/lib/project-notices'
import { useAppMode } from './useAppMode'
import { useProject } from './useProject'

/**
 * File > Import SVG: asks for a file and puts its outlines on the canvas. Design only. Opening
 * another project, or closing this one, ends an import that is still going.
 */
export function useImportSvg(): { canImport: boolean; importFile: () => Promise<void> } {
  const { engine, containerRef, sidebarRef } = useLayoutEngineContext()
  const { mode, activeTool, setActiveTool } = useAppMode()
  const loadId = useProject((s) => s.loadId)
  const asking = useRef(false)
  const controller = useRef<AbortController>(null)

  useEffect(() => () => controller.current?.abort(), [engine, loadId])

  const importFile = useCallback(async () => {
    const canvas = containerRef.current
    // One file at a time.
    if (!engine || !canvas || asking.current) return
    asking.current = true
    const current = new AbortController()
    controller.current = current
    try {
      const result = await window.api.import.svg()
      if (current.signal.aborted) return
      if (!result.success || !result.data) {
        if (result.reason !== 'cancelled') notifySvgNotRead(result.reason, result.error)
        return
      }
      // The middle of the canvas that shows: the sidebar covers its left side.
      const { left, right, height } = canvas.getBoundingClientRect()
      const covered = Math.max(
        0,
        (sidebarRef.current?.getBoundingClientRect().right ?? left) - left
      )
      const center = engine.screenToWorld((covered + right - left) / 2, height / 2)
      // Outlines are selected once they are in, which they can't be in baseplate mode.
      if (activeTool === 'baseplate') {
        engine.setBaseplateMode(false)
        setActiveTool('select')
      }
      if (await importSvg(engine, result.data, center, current)) setActiveTool('select')
    } catch (error) {
      notifySvgNotRead(undefined, String(error))
    } finally {
      asking.current = false
    }
  }, [engine, containerRef, sidebarRef, activeTool, setActiveTool])

  return { canImport: mode === 'layout' && engine !== null, importFile }
}
