/**
 * Exporting the baked bins: which ones, whether they are ready, and writing the file.
 * The top bar and the File menu both export through this, so they always agree.
 */
import { useCallback, useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useLayoutEngine, useEngineState, isBinGroup } from '@/layout-engine'
import type { BinMetadata, LayoutGroup } from '@/layout-engine'
import { useAppMode } from './useAppMode'
import { useProject } from './useProject'
import { useProjectName } from './useProjectName'
import { usePlateSpacing } from './usePlateSpacing'
import { usePrintBed } from './usePrintBed'
import {
  buildSTLArrayBuffer,
  build3MFArrayBuffer,
  placementsFromGroups,
  placementsFromPlate
} from '@/lib/export-baked'
import type { BinPlacement } from '@/lib/export-baked'
import { checkedBins, exportTitle } from '@/lib/export-plan'
import { storedName } from '@/lib/item-name'
import { binFootprint } from '@/lib/print-bed'
import { planPlates } from '@/lib/print-plates'
import type { PlatePlan } from '@/lib/print-plates'
import { dismissNotOnPlates, notifyNotOnPlates } from '@/lib/project-notices'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import type { BatchExportFile, ExportFormat } from '../../../shared/types/export'

/** One file holding every exported bin, a file for each, or a file for each print plate. */
export type ExportFiles = 'one' | 'perBin' | 'perPlate'

/** What Preview shows: the bins where they are in Design, or laid out on print plates. */
export type PreviewView = 'layout' | 'plates'

type Bin = LayoutGroup & { metadata: BinMetadata }

/**
 * What the person asked for. Bins are checked until unchecked, so a new bin starts checked.
 * `useExportChoiceReset` checks them all again.
 */
const useExportOptions = create<{
  unchecked: string[]
  /** The choice for the layout. The plates always export a file per plate. */
  files: ExportFiles
  view: PreviewView
  /** Whether the Export popover in the top bar is showing. */
  menuOpen: boolean
  /** Whether an export is under way, until its files are saved. */
  exporting: boolean
  /** A bin asked for on its own from Design: the one bin checked on arriving in Preview. */
  onlyNext: string | null
}>(() => ({
  unchecked: [],
  files: 'one',
  view: 'layout',
  menuOpen: false,
  exporting: false,
  onlyNext: null
}))

/** Whether the Export popover in the top bar is showing, and a way to show or hide it. */
export function useExportMenuOpen(): [boolean, (open: boolean) => void] {
  const open = useExportOptions((s) => s.menuOpen)
  return [open, (menuOpen) => useExportOptions.setState({ menuOpen })]
}

/** Whether an export is under way, from building its files to saving them. */
export function useExporting(): boolean {
  return useExportOptions((s) => s.exporting)
}

/**
 * Ask for one bin to be exported on its own. Call it, then go to Preview: only that bin is
 * checked there, and Export is open. The bin is asked for by itself, so not as a plate.
 */
export function exportOnly(binId: string): void {
  useExportOptions.setState((s) => ({
    onlyNext: binId,
    view: 'layout',
    files: s.files === 'perPlate' ? 'one' : s.files
  }))
}

export interface ExportCommands {
  /** Every bin in the project. */
  bins: Bin[]
  /** The checked bins: what an export would hold now. */
  chosen: Bin[]
  setChecked: (binId: string, checked: boolean) => void
  setAllChecked: (checked: boolean) => void
  /** `perPlate` while the plates show. Otherwise the choice, with more than one bin to choose. */
  files: ExportFiles
  setFiles: (files: ExportFiles) => void
  view: PreviewView
  setView: (view: PreviewView) => void
  /**
   * The chosen bins on print plates, as they are shown and exported. Null when `files` is not
   * `perPlate`, and when no print bed is chosen.
   */
  plates: PlatePlan | null
  /** Whether every chosen bin has been built, in Preview, and no export is under way. */
  canExport: boolean
  exportAs: (format: ExportFormat) => Promise<void>
}

export function useExport(): ExportCommands {
  const engine = useLayoutEngine()
  const { tick } = useEngineState()
  const { mode } = useAppMode()
  const bakeResults = useProject((s) => s.bakeResults)
  const bakeStatus = useProject((s) => s.bakeStatus)
  const exportSTL = useProject((s) => s.exportSTL)
  const export3MF = useProject((s) => s.export3MF)
  const exportBatch = useProject((s) => s.exportBatch)
  const projectName = useProjectName()
  const unchecked = useExportOptions((s) => s.unchecked)
  const wantedFiles = useExportOptions((s) => s.files)
  const view = useExportOptions((s) => s.view)
  const exporting = useExporting()
  const bed = usePrintBed()
  const spacing = usePlateSpacing()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bins = useMemo(() => (engine?.getAllGroups() ?? []).filter(isBinGroup), [engine, tick])
  // With one bin there is nothing to choose, and no checkbox is shown.
  const chosen = useMemo(
    () => (bins.length > 1 ? checkedBins(bins, unchecked) : bins),
    [bins, unchecked]
  )
  // What is exported from the plates is what they show, so there is nothing to choose there.
  const files: ExportFiles = view === 'plates' ? 'perPlate' : bins.length > 1 ? wantedFiles : 'one'

  const usesPlates = mode === 'review' && files === 'perPlate'
  const plates = useMemo(
    () =>
      usesPlates && bed
        ? planPlates(
            chosen.map((bin) => ({ id: bin.id, ...binFootprint(bin.metadata, gridfinity) })),
            bed,
            spacing
          )
        : null,
    [usesPlates, bed, chosen, gridfinity, spacing]
  )

  // Bins are only built in Preview. In Design the last build can be out of date.
  const canExport =
    mode === 'review' &&
    !exporting &&
    chosen.length > 0 &&
    chosen.every((b) => bakeStatus.get(b.id) === 'ready') &&
    (files !== 'perPlate' || (plates !== null && plates.plates.length > 0))

  const exportAs = useCallback(
    async (format: ExportFormat) => {
      /** One file holding `binsInFile`. Without `placements`, a bin sits at the origin. */
      const build = async (
        binsInFile: Bin[],
        title: string,
        placements?: Map<string, BinPlacement>
      ): Promise<ArrayBuffer | null> => {
        const meshes = new Map(
          binsInFile.flatMap((bin) => {
            const baked = bakeResults.get(bin.id)
            return baked ? [[bin.id, baked] as const] : []
          })
        )
        return format === 'stl'
          ? buildSTLArrayBuffer(meshes, placements)
          : build3MFArrayBuffer(meshes, title, placements)
      }
      const save = format === 'stl' ? exportSTL : export3MF
      const binName = (bin: Bin): string => storedName(bin.metadata) ?? 'Bin'

      /** A single file needs no folder: it goes through the ordinary save dialog. */
      const saveAll = async (built: BatchExportFile[]): Promise<boolean> => {
        if (built.length === 1) return save(built[0].data, `${built[0].name}.${format}`)
        return built.length > 1 && exportBatch(built, format)
      }

      if (files === 'perBin') {
        const built: BatchExportFile[] = []
        for (const bin of chosen) {
          const data = await build([bin], binName(bin))
          if (data) built.push({ name: binName(bin), data })
        }
        await saveAll(built)
        return
      }

      if (files === 'perPlate') {
        if (!plates) return
        const byId = new Map(chosen.map((bin) => [bin.id, bin]))
        const built: BatchExportFile[] = []
        for (const [i, plate] of plates.plates.entries()) {
          const name = `${projectName} - plate ${i + 1}`
          const onPlate = plate.flatMap(({ id }) => byId.get(id) ?? [])
          const data = await build(onPlate, name, placementsFromPlate(plate))
          if (data) built.push({ name, data })
        }
        // Said again once the files are there: the File menu exports without showing it.
        if ((await saveAll(built)) && plates.unplaced.length > 0) {
          notifyNotOnPlates(
            plates.unplaced.map(({ id }) => storedName(byId.get(id)?.metadata)),
            plates.unplaced.filter(({ fitsMargin }) => fitsMargin !== null).length
          )
        }
        return
      }

      const title = exportTitle(
        projectName,
        bins,
        chosen.map((bin) => ({ id: bin.id, name: storedName(bin.metadata) }))
      )
      const data = await build(chosen, title, placementsFromGroups(chosen))
      if (data) await save(data, `${title}.${format}`)
    },
    [bakeResults, bins, chosen, export3MF, exportBatch, exportSTL, files, plates, projectName]
  )

  return {
    bins,
    chosen,
    setChecked: (binId, checked) =>
      useExportOptions.setState((s) => ({
        unchecked: checked ? s.unchecked.filter((id) => id !== binId) : [...s.unchecked, binId]
      })),
    setAllChecked: (checked) =>
      useExportOptions.setState({ unchecked: checked ? [] : bins.map((bin) => bin.id) }),
    files,
    setFiles: (next) => useExportOptions.setState({ files: next }),
    view,
    setView: (next) => useExportOptions.setState({ view: next }),
    plates,
    canExport,
    exportAs: async (format) => {
      // The buttons are disabled only once this has been drawn. A second click can come before.
      if (useExportOptions.getState().exporting) return
      useExportOptions.setState({ exporting: true })
      dismissNotOnPlates()
      try {
        await exportAs(format)
      } finally {
        useExportOptions.setState({ exporting: false })
      }
    }
  }
}

/**
 * Check every bin again when the person leaves Preview or the project changes. A bin is then
 * only ever left out by a choice made with the bins in view, never by one left over from
 * earlier that would quietly export part of a project. Mount once.
 */
export function useExportChoiceReset(): void {
  const engine = useLayoutEngine()
  const { mode } = useAppMode()
  const projectKey = useProject((s) => s.project?.settings.createdAt)
  useEffect(() => {
    // The one exception: a bin asked for on its own, on the way into Preview.
    const only = mode === 'review' ? useExportOptions.getState().onlyNext : null
    const others = only
      ? (engine?.getAllGroups() ?? []).map((group) => group.id).filter((id) => id !== only)
      : []
    useExportOptions.setState({ unchecked: others, menuOpen: only !== null, onlyNext: null })
  }, [engine, mode, projectKey])
}
