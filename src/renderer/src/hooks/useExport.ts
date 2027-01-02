/**
 * Exporting the baked bins and baseplates: which ones, whether they are ready, and writing the file.
 * The top bar and the File menu both export through this, so they always agree.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { create } from 'zustand'
import { onLayoutChange, useLayoutEngine, useEngineState, isBinGroup } from '@/layout-engine'
import { useAppMode } from './useAppMode'
import { useProject } from './useProject'
import { useProjectName } from './useProjectName'
import { usePlateSpacing } from './usePlateSpacing'
import { usePrintBed } from './usePrintBed'
import {
  buildSTLArrayBuffer,
  build3MFArrayBuffer,
  placementsFromItems,
  placementsFromPlate
} from '@/lib/export-baked'
import type { MeshPlacement } from '@/lib/export-baked'
import { exportItems, hasBinsInPlace, itemLabel } from '@/lib/export-items'
import type { ExportItem, ItemKind } from '@/lib/export-items'
import { checkedItems, exportTitle, itemTitle } from '@/lib/export-plan'
import { finishFields } from '@/lib/pending-commits'
import { planPlates } from '@/lib/print-plates'
import type { PlatePlan } from '@/lib/print-plates'
import {
  dismissNotOnPlates,
  notifyBinsInPlace,
  notifyExportFailed,
  notifyExportTooLarge,
  notifyNotOnPlates
} from '@/lib/project-notices'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import type { BatchExportFile, ExportFormat } from '../../../shared/types/export'
import type { PrintViewId } from '../../../shared/names'

/** What is said while an export's files are made and saved. */
export const EXPORTING_TEXT = 'Exporting…'

/** One file holding all that is exported, a file for each item, or one for each print plate. */
export type ExportFiles = 'one' | 'perItem' | 'perPlate'

/** What Print shows: everything where it is in Design, or laid out on print plates. */
export type PrintView = PrintViewId

/**
 * What the person asked for. Items are checked until unchecked, so a new one starts checked.
 * `useExportChoiceReset` checks them all again.
 */
const useExportOptions = create<{
  unchecked: string[]
  /** The choice for the layout. The plates always export a file per plate. */
  files: ExportFiles
  view: PrintView
  /** Whether the Export popover in the top bar is showing. */
  menuOpen: boolean
  /** Whether a press on the 3D view closed it, so its button does not get the keyboard back. */
  menuPressedAway: boolean
  /** Whether an export is under way, until its files are saved. */
  exporting: boolean
  /** The format asked for in the File menu, until the model is built and its export starts. */
  waiting: ExportFormat | null
  /** A bin asked for on its own from Design: the one bin checked on arriving in Print. */
  onlyNext: string | null
  /** Whether the choice outlives the visit to Design that is going on, to place cuts. */
  kept: boolean
}>(() => ({
  unchecked: [],
  files: 'one',
  view: 'layout',
  menuOpen: false,
  menuPressedAway: false,
  exporting: false,
  waiting: null,
  onlyNext: null,
  kept: false
}))

/** Keep what is checked through the next visit to Design, until Print shows again. */
export function keepExportChoice(): void {
  useExportOptions.setState({ kept: true })
}

/** Check everything again: the visit to Design that kept the choice turned into another. */
export function forgetExportChoice(): void {
  useExportOptions.setState({ kept: false, unchecked: [] })
}

/** Whether the Export popover in the top bar is showing, and a way to show or hide it. */
export function useExportMenuOpen(): [boolean, (open: boolean) => void] {
  const open = useExportOptions((s) => s.menuOpen)
  return [
    open,
    (menuOpen) =>
      useExportOptions.setState(menuOpen ? { menuOpen, menuPressedAway: false } : { menuOpen })
  ]
}

/** Close the Export popover for a press outside it. */
export function pressExportMenuAway(): void {
  useExportOptions.setState({ menuOpen: false, menuPressedAway: true })
}

/** Whether the Export popover was last closed with `pressExportMenuAway`. */
export function exportMenuPressedAway(): boolean {
  return useExportOptions.getState().menuPressedAway
}

/** Whether an export is under way, from building its files to saving them. */
export function useExporting(): boolean {
  return useExportOptions((s) => s.exporting)
}

/** The format that waits for the model to be built, or null. */
export function useWaitingExport(): ExportFormat | null {
  return useExportOptions((s) => s.waiting)
}

/** Forget the export that waits: what it would save is no longer what was asked for. */
export function dropWaitingExport(): void {
  if (useExportOptions.getState().waiting) useExportOptions.setState({ waiting: null })
}

/**
 * Export from the File menu. The request waits in Print for the model, where `ExportMenu` starts it
 * or says what is in its way. In Print it is for what is checked, as Export's own buttons are. From
 * Design, where nothing shows what is checked, it is for everything. A second one replaces the
 * first.
 */
export function useRequestExport(): (format: ExportFormat) => void {
  const { mode, setMode, setActiveTool } = useAppMode()
  return (format) => {
    if (useExportOptions.getState().exporting) return
    // Before the request: an edit after it drops it.
    finishFields()
    if (mode === 'review') {
      useExportOptions.setState({ waiting: format, menuOpen: false })
      return
    }
    useExportOptions.setState({ waiting: format, unchecked: [], onlyNext: null, kept: false })
    // Print builds everything again on arrival. What failed the last time is judged by that.
    useProject.setState(({ bakeStatus }) => ({
      bakeStatus: new Map([...bakeStatus].filter(([, status]) => status !== 'error')),
      bakeReasons: new Map()
    }))
    setMode('review')
    setActiveTool(null)
  }
}

/**
 * Drop an export that waits once the layout or the project's settings change, and a file per plate
 * once the printer or the plates' margin does. What is checked drops it in `useExport`, and leaving Print or another project in
 * `useExportChoiceReset`. Mount once.
 */
export function useWaitingExportDrops(): void {
  const engine = useLayoutEngine()
  useEffect(() => (engine ? onLayoutChange(engine, dropWaitingExport) : undefined), [engine])
  const bed = usePrintBed()
  const spacing = usePlateSpacing()
  const gridfinity = useProject((s) => s.project?.gridfinity)
  const last = useRef({ bed, spacing, gridfinity })
  useEffect(() => {
    const was = last.current
    last.current = { bed, spacing, gridfinity }
    const { files, view } = useExportOptions.getState()
    const perPlate = files === 'perPlate' || view === 'plates'
    if (was.gridfinity !== gridfinity || (perPlate && (was.bed !== bed || was.spacing !== spacing)))
      dropWaitingExport()
  }, [bed, spacing, gridfinity])
}

/**
 * Ask for one bin to be exported on its own. Call it, then go to Print: only that bin is
 * checked there, and Export is open. The bin is asked for by itself, so not as a plate.
 */
export function exportOnly(binId: string): void {
  useExportOptions.setState((s) => ({
    onlyNext: binId,
    kept: false,
    view: 'layout',
    files: s.files === 'perPlate' ? 'one' : s.files
  }))
}

export interface ExportCommands {
  /** Every bin in the project, then every baseplate. */
  items: ExportItem[]
  /** The checked ones: what an export would hold now. */
  chosen: ExportItem[]
  setChecked: (id: string, checked: boolean) => void
  /** Check or uncheck every bin, or every baseplate. */
  setAllChecked: (kind: ItemKind, checked: boolean) => void
  /** `perPlate` while the plates show. Otherwise the choice, with more than one item to choose. */
  files: ExportFiles
  setFiles: (files: ExportFiles) => void
  view: PrintView
  setView: (view: PrintView) => void
  /**
   * The chosen items on print plates, as they are shown and exported. Null when `files` is not
   * `perPlate`, and when no print bed is chosen.
   */
  plates: PlatePlan | null
  /** Whether every chosen item has been built, in Print, and no export is under way. */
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

  const items = useMemo(
    () =>
      engine
        ? exportItems(
            engine.getAllGroups().filter(isBinGroup),
            engine.getAllBaseplates(),
            gridfinity
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, tick, gridfinity]
  )
  // With one item there is nothing to choose, and no checkbox is shown.
  const chosen = useMemo(
    () => (items.length > 1 ? checkedItems(items, unchecked) : items),
    [items, unchecked]
  )
  // What is exported from the plates is what they show, so there is nothing to choose there.
  const files: ExportFiles = view === 'plates' ? 'perPlate' : items.length > 1 ? wantedFiles : 'one'

  const usesPlates = mode === 'review' && files === 'perPlate'
  const plates = useMemo(
    () =>
      usesPlates && bed
        ? planPlates(
            chosen.map(({ id, footprint }) => ({ id, ...footprint })),
            bed,
            spacing
          )
        : null,
    [usesPlates, bed, chosen, spacing]
  )

  // Nothing is built outside Print. In Design the last build can be out of date.
  const canExport =
    mode === 'review' &&
    !exporting &&
    chosen.length > 0 &&
    chosen.every(({ id }) => bakeStatus.get(id) === 'ready') &&
    (files !== 'perPlate' || (plates !== null && plates.plates.length > 0))

  const exportAs = useCallback(
    async (format: ExportFormat) => {
      /** One file holding `inFile`. Without `placements`, an item sits at the origin. */
      const build = async (
        inFile: ExportItem[],
        title: string,
        placements?: Map<string, MeshPlacement>
      ): Promise<ArrayBuffer> => {
        const meshes = new Map(
          inFile.map((item) => {
            const baked = bakeResults.get(item.id)
            // Never a file with something missing from it.
            if (!baked) throw new Error(`${itemLabel(item)} has not been built`)
            return [item.id, baked]
          })
        )
        // With a baseplate in it, a 3MF file has an object for each item. Bins alone are one,
        // except on a plate: BambuStudio checks the outline around each object against the
        // corner the printer keeps free, and one around all of them could cross it.
        const objectNames =
          files === 'perPlate' || inFile.some((item) => item.kind === 'baseplate')
            ? new Map(inFile.map((item) => [item.id, itemLabel(item)]))
            : undefined
        const data = await (format === 'stl'
          ? buildSTLArrayBuffer(meshes, placements)
          : build3MFArrayBuffer(meshes, title, placements, objectNames))
        if (!data) throw new Error('Nothing to export')
        return data
      }
      const save = format === 'stl' ? exportSTL : export3MF

      /** A single file needs no folder: it goes through the ordinary save dialog. */
      const saveAll = async (built: BatchExportFile[]): Promise<boolean> => {
        if (built.length === 1) return save(built[0].data, `${built[0].name}.${format}`)
        return built.length > 1 && exportBatch(built, format)
      }

      if (files === 'perItem') {
        const built: BatchExportFile[] = []
        for (const item of chosen) {
          const name = itemTitle(projectName, item)
          built.push({ name, data: await build([item], name) })
        }
        await saveAll(built)
        return
      }

      if (files === 'perPlate') {
        if (!plates) return
        const byId = new Map(chosen.map((item) => [item.id, item]))
        const built: BatchExportFile[] = []
        for (const [i, plate] of plates.plates.entries()) {
          const name = `${projectName} - plate ${i + 1}`
          const onPlate = plate.flatMap(({ id }) => byId.get(id) ?? [])
          built.push({ name, data: await build(onPlate, name, placementsFromPlate(plate)) })
        }
        // Said again once the files are there: the File menu exports without showing it.
        if ((await saveAll(built)) && plates.unplaced.length > 0) {
          notifyNotOnPlates(
            plates.unplaced.flatMap(({ id }) => byId.get(id) ?? []),
            plates.unplaced.filter(({ fitsMargin }) => fitsMargin !== null).length
          )
        }
        return
      }

      const title = exportTitle(projectName, items, chosen)
      const data = await build(chosen, title, placementsFromItems(chosen))
      // Said again once the file is there: the File menu exports without showing it.
      if ((await save(data, `${title}.${format}`)) && hasBinsInPlace(chosen)) notifyBinsInPlace()
    },
    [bakeResults, items, chosen, export3MF, exportBatch, exportSTL, files, plates, projectName]
  )

  return {
    items,
    chosen,
    setChecked: (id, checked) =>
      useExportOptions.setState((s) => ({
        waiting: null,
        unchecked: checked ? s.unchecked.filter((other) => other !== id) : [...s.unchecked, id]
      })),
    setAllChecked: (kind, checked) =>
      useExportOptions.setState((s) => {
        const ids = items.filter((item) => item.kind === kind).map((item) => item.id)
        const others = s.unchecked.filter((id) => !ids.includes(id))
        return { waiting: null, unchecked: checked ? others : [...others, ...ids] }
      }),
    files,
    setFiles: (next) => useExportOptions.setState({ files: next, waiting: null }),
    view,
    setView: (next) => useExportOptions.setState({ view: next, waiting: null }),
    plates,
    canExport,
    exportAs: async (format) => {
      // The buttons are disabled only once this has been drawn. A second click can come before.
      if (useExportOptions.getState().exporting) return
      useExportOptions.setState({ exporting: true })
      dismissNotOnPlates()
      try {
        await exportAs(format)
      } catch (err) {
        // The files that are written say so themselves. This is one that couldn't be made.
        if (err instanceof RangeError)
          notifyExportTooLarge(files !== 'perItem' && chosen.length > 1)
        else notifyExportFailed(err instanceof Error ? err.message : undefined)
      } finally {
        useExportOptions.setState({ exporting: false })
      }
    }
  }
}

/**
 * Check everything again when the person leaves Print or the project changes. An item is then
 * only ever left out by a choice made with them in view, never by one left over from
 * earlier that would quietly export part of a project. Going to Design to place cuts and coming
 * back is not leaving (`keepExportChoice`). Mount once.
 */
export function useExportChoiceReset(): void {
  const engine = useLayoutEngine()
  const { mode } = useAppMode()
  const projectKey = useProject((s) => s.project?.settings.createdAt)
  const project = useRef(projectKey)
  useEffect(() => {
    const kept = useExportOptions.getState().kept && project.current === projectKey
    if (mode !== 'review' || project.current !== projectKey) dropWaitingExport()
    project.current = projectKey
    if (kept) {
      useExportOptions.setState({
        menuOpen: false,
        menuPressedAway: false,
        kept: mode !== 'review'
      })
      return
    }
    // The one exception: a bin asked for on its own, on the way into Print.
    const only = mode === 'review' ? useExportOptions.getState().onlyNext : null
    const others = only
      ? [...(engine?.getAllGroups() ?? []), ...(engine?.getAllBaseplates() ?? [])]
          .map(({ id }) => id)
          .filter((id) => id !== only)
      : []
    useExportOptions.setState({
      unchecked: others,
      menuOpen: only !== null,
      menuPressedAway: false,
      onlyNext: null,
      kept: false
    })
  }, [engine, mode, projectKey])
}
