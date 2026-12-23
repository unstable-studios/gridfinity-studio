import { useCallback, useRef } from 'react'
import { useLayoutEngineContext } from '@/layout-engine'
import { importSvg } from '@/lib/import-svg'
import { notifySvgNotRead } from '@/lib/project-notices'
import { useAppMode } from './useAppMode'

/** File > Import SVG: asks for a file and puts its outlines on the canvas. Design only. */
export function useImportSvg(): { canImport: boolean; importFile: () => Promise<void> } {
  const { engine, containerRef, sidebarRef } = useLayoutEngineContext()
  const { mode, setActiveTool } = useAppMode()
  const asking = useRef(false)

  const importFile = useCallback(async () => {
    const canvas = containerRef.current
    // One dialog at a time.
    if (!engine || !canvas || asking.current) return
    asking.current = true
    try {
      const result = await window.api.import.svg()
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
      if (importSvg(engine, result.data, center)) setActiveTool('select')
    } catch (error) {
      notifySvgNotRead(undefined, String(error))
    } finally {
      asking.current = false
    }
  }, [engine, containerRef, sidebarRef, setActiveTool])

  return { canImport: mode === 'layout' && engine !== null, importFile }
}
