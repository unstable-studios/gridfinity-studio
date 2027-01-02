import { useCallback, useEffect } from 'react'
import { useAppMode } from '@/hooks/useAppMode'
import { forgetExportChoice, keepExportChoice } from '@/hooks/useExport'
import { usePrintBed } from '@/hooks/usePrintBed'
import { useProject } from '@/hooks/useProject'
import { useSplitMode } from '@/hooks/useSplitMode'
import { useLayoutEngine } from '@/layout-engine'
import { binTooBig } from '@/lib/print-bed'
import { autoCuts } from '@/lib/split-bin'
import { startCuts } from '@/lib/split-cuts'
import type { BinUnits } from '@/lib/split-cuts'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'

/**
 * Start placing a bin's cuts by hand, from its properties or from Print: the cuts that fit when it
 * is too big for the bed, and otherwise one across its middle. They are drawn on the canvas, so
 * from Print this goes to Design, and `useEndCuts` comes back.
 */
export function usePlaceCuts(): (bin: BinUnits & { id: string }) => void {
  const engine = useLayoutEngine()
  const { mode, setMode, setActiveTool } = useAppMode()
  const bed = usePrintBed()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  return (bin) => {
    if (!engine) return
    const fitting = bed && binTooBig(bin, gridfinity, bed) ? autoCuts(bin, gridfinity, bed) : null
    const fromPrint = mode === 'review'
    // Selected first: the canvas ends the cuts of a bin that isn't.
    if (fromPrint) engine.select([bin.id])
    useSplitMode.getState().start(bin.id, fitting ?? startCuts(bin), fromPrint)
    if (!fromPrint) return
    keepExportChoice()
    setMode('layout')
    setActiveTool('select')
  }
}

/** End placing cuts, split or not, and go back to Print when they were started there. */
export function useEndCuts(): () => void {
  const { setMode, setActiveTool } = useAppMode()
  return useCallback(() => {
    const { binId, fromPrint, stop } = useSplitMode.getState()
    stop()
    if (!fromPrint) return
    useSplitMode.setState({ returnTo: binId })
    setMode('review')
    setActiveTool(null)
  }, [setMode, setActiveTool])
}

/** The cuts ended by themselves, as when something else was selected: Design stays. */
export function dropCuts(): void {
  const { fromPrint, stop } = useSplitMode.getState()
  stop()
  if (fromPrint) forgetExportChoice()
}

/**
 * Going to Print, by the bar too, ends placing cuts: there is no canvas to place them on. Mount
 * once.
 */
export function useCutsEndInPrint(): void {
  const { mode } = useAppMode()
  useEffect(() => {
    if (mode === 'review') useSplitMode.getState().stop()
    else useSplitMode.setState({ returnTo: null })
  }, [mode])
}
