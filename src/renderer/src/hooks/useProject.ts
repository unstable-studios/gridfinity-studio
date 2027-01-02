/**
 * Zustand store for project state.
 *
 * Entity/bin mutations and hand-rolled undo/redo have been removed.
 * The LayoutEngine is now the source of truth for shapes and groups.
 * Undo/redo is handled by useEngineUndoRedo (snapshot-based).
 *
 * This store manages: project metadata, gridfinity config, file I/O,
 * layout snapshot persistence, export operations, and bake results.
 */

import { create } from 'zustand'
import { overBinLimits } from '../../../shared/bin-limits'
import { CURRENT_SCHEMA_VERSION, createEmptyProject } from '../../../shared/types/project'
import { repairProject } from '../../../shared/validation/project-validator'
import { limitNewProjectDefaults, loadNewProjectDefaults } from '@/lib/new-project-defaults'
import type {
  ProjectData,
  GlobalSettings,
  GridfinityConfig,
  LayoutSnapshotData
} from '../../../shared/types/project'
import type { BaseplateSettings } from '../../../shared/baseplates'
import type { OperationResult } from '../../../shared/types/results'
import type { BakedMesh } from '../../../shared/types/worker'
import type { BatchExportFile, ExportFormat } from '../../../shared/types/export'
import { downloadBlob } from '../lib/download-blob'
import type { ExampleProject } from '../lib/example-projects'
import { fileName } from '../lib/file-errors'
import { withSpace } from '../lib/new-project-space'
import type { NewSpace } from '../lib/new-project-space'
import { storedName } from '../lib/item-name'
import {
  notifyDefaultsLimited,
  notifyExported,
  notifyExportFailed,
  notifyOpenFailed,
  notifyOverBinLimits,
  notifySaveFailed
} from '../lib/project-notices'

export interface BakeResult {
  mesh: BakedMesh
  timestamp: number
  warnings: string[]
}

/**
 * Per-bin bake state.
 * - `baking`: a bake is currently in flight; any cached `bakeResults` entry
 *   for this bin is stale and should not be exported.
 * - `ready`: the latest bake completed successfully; `bakeResults` has the
 *   matching mesh.
 * - `error`: the latest bake failed; UI should surface the failure and not
 *   export.
 */
export type BakeStatus = 'baking' | 'ready' | 'error'

// ─── Store shape ────────────────────────────────────────────

interface ProjectState {
  project: ProjectData | null
  filePath: string | null
  /**
   * Counts every project put in place (new, opened or example). Each load has its own value,
   * so the layout engine reloads when the same file is opened again, which `settings.createdAt`
   * cannot tell apart. Not saved with the session: a reload starts over at 0.
   */
  loadId: number
  /**
   * The view a project opens on, when it is not the view as it was left. `load` is the `loadId`
   * it holds for. A new project made with a size opens on its `space`, fitted. An example opens
   * on the `home` view, where it is built: chosen in File > New from example, the view is the
   * open project's, which can be far from there. Any other project opens with the view where
   * it is. Not saved with the session.
   */
  openingView: { load: number; view: 'space' | 'home' } | null
  /**
   * The project as it is in its file, or as it was opened, in JSON. Null when that is not known:
   * a new project has no file, a session kept across a reload holds only the changed one, and a
   * save that is under way or has failed can have left anything in the file.
   */
  savedJson: string | null
  /**
   * Whether the project differs from `savedJson`. When that is not known every change sets it,
   * and only a save clears it.
   */
  isModified: boolean
  recentProjects: string[]
  bakeResults: Map<string, BakeResult>
  /**
   * Bake state per bin. Distinct from `bakeResults`: a bin can be in `baking`
   * while still having a (now-stale) entry in `bakeResults`. Export gating
   * and the Preview sidebar's status pip read from this map.
   */
  bakeStatus: Map<string, BakeStatus>
  /** Why a bin in `error` could not be built, as Preview says it. Only those with a known reason. */
  bakeReasons: Map<string, string>

  // Project metadata mutations
  updateSettings: (patch: Partial<GlobalSettings>) => void
  updateGridfinity: (config: GridfinityConfig) => void
  updateBaseplates: (patch: Partial<BaseplateSettings>) => void

  // File operations
  saveProject: (targetPath?: string) => Promise<boolean>
  saveProjectAs: () => Promise<boolean>
  loadProject: (targetPath?: string) => Promise<boolean>
  /**
   * Start a project in place of the open one. With `space` it starts with that space and, if
   * asked for, the baseplate that fills it, as what it begins with: nothing to undo.
   */
  createNewProject: (config?: {
    name?: string
    baseUnit?: number
    tolerance?: number
    space?: NewSpace
  }) => void
  /** Open a bundled example as a new project with no file. */
  openExample: (example: ExampleProject) => void
  loadRecentProjects: () => Promise<void>

  // Export operations
  exportSTL: (stlData: ArrayBuffer, suggestedFilename?: string) => Promise<boolean>
  export3MF: (data: ArrayBuffer, suggestedFilename?: string) => Promise<boolean>
  /** Write one file per entry to a folder the person chooses. */
  exportBatch: (files: BatchExportFile[], format: ExportFormat) => Promise<boolean>

  /**
   * Take the layout as the engine has it. With `loaded` the engine has only just read it from the
   * project: what that filled in or put right is not a change of the person's.
   */
  setLayoutSnapshot: (snapshot: LayoutSnapshotData, options?: { loaded?: boolean }) => void

  /**
   * Register a callback that runs before every save operation.
   * Used by useProjectEngineSync to capture the engine snapshot into the project.
   * Returns an unsubscribe function.
   */
  registerBeforeSave: (cb: () => void) => () => void

  // Bake results
  setBakeResult: (binId: string, result: BakeResult | null) => void
  /** Give the reason with an `error`, when there is one to say. */
  setBakeStatus: (binId: string, status: BakeStatus | null, reason?: string) => void
  clearAllBakeResults: () => void
}

// ─── Session persistence ────────────────────────────────────

const SESSION_KEY = 'gfstudio:session'

interface SessionData {
  project: ProjectData | null
  filePath: string | null
  isModified: boolean
}

function loadSession(): SessionData {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (raw) {
      const session = JSON.parse(raw) as SessionData
      // A project kept across a reload skips the checks a file goes through. One left by
      // another format of the app is dropped, not opened as if it were this one.
      const version = session.project?.schemaVersion
      if (session.project === null || version === CURRENT_SCHEMA_VERSION) return session
    }
  } catch {
    // ignore corrupt data
  }
  return { project: null, filePath: null, isModified: false }
}

function saveSession(state: SessionData): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(state))
}

// ─── Before-save callbacks ───────────────────────────────────

const beforeSaveCallbacks = new Set<() => void>()

// ─── Store ──────────────────────────────────────────────────

const saved = loadSession()

/** What a project put in place starts with: as it was opened, so with nothing to save. */
function unchanged(project: ProjectData): Pick<ProjectState, 'savedJson' | 'isModified'> {
  return { savedJson: JSON.stringify(project), isModified: false }
}

/** The project after a change, which can also be back to what is saved, as after Undo. */
function changed(
  project: ProjectData,
  savedJson: string | null
): Pick<ProjectState, 'project' | 'isModified'> {
  return { project, isModified: savedJson === null || JSON.stringify(project) !== savedJson }
}

const useProjectStore = create<ProjectState>()((set, get, api) => {
  type Write = (project: ProjectData, filePath: string | null) => Promise<OperationResult<string>>

  /** The number of the last save started. */
  let lastSave = 0
  /** The saves running that can still say what is in the project's file, and what ends the wait. */
  const running = new Map<number, () => void>()
  const letGo = (which: (save: number) => boolean): void => {
    for (const [save, end] of running) {
      if (!which(save)) continue
      running.delete(save)
      end()
    }
  }
  /** What the project's file held, by the saves that have ended, as `savedJson` says it. */
  let fileJson: string | null = null

  /**
   * Save the project as it is now, and go by what is in the file afterwards. The project can
   * change meanwhile, and another can take its place, which this then leaves alone.
   *
   * Another save can be running, for as long as a network drive takes to answer, so none waits
   * for another here. The main process writes to one file in turn, by when each save had the
   * file to write to: at once, or after its dialog. Once a newer save has succeeded, or another
   * project is open, how an older one ends says nothing about the project any more. Whoever
   * waits for it is then told that it did not save: closing the window or opening another
   * project is not to go ahead long after it was asked for.
   */
  const saveWith = async (write: Write): Promise<boolean> => {
    for (const cb of beforeSaveCallbacks) cb()
    const { project, filePath, savedJson } = get()
    if (!project) return false
    // Taken now: the engine can change the objects in it while they are being written.
    const json = JSON.stringify(project)
    if (running.size === 0) fileJson = savedJson
    const save = ++lastSave
    const overtaken = new Promise<false>((resolve) => running.set(save, () => resolve(false)))
    set({ savedJson: null })

    /** Go by what is in the project's file now, which one still running can be writing over. */
    const setSaved = (path: string | null): void => {
      const now = get().project
      const known = running.size === 0 ? fileJson : null
      if (now) set({ filePath: path, savedJson: known, ...changed(now, known) })
    }
    const finish = async (): Promise<boolean> => {
      let result: OperationResult<string>
      try {
        result = await write(project, filePath)
      } catch (err) {
        result = { success: false, error: err instanceof Error ? err.message : undefined }
      }
      const counts = running.delete(save)
      if (result.success) {
        if (counts) {
          letGo((other) => other < save)
          fileJson = json
          setSaved(result.data ?? filePath)
        }
        return true
      }
      // Canceled or not valid, nothing was written, so the file is as it was.
      if (counts && result.reason !== 'cancelled' && result.reason !== 'invalid') fileJson = null
      if (counts) setSaved(get().filePath)
      if (result.reason !== 'cancelled') notifySaveFailed(result.reason, result.error)
      return false
    }
    return Promise.race([finish(), overtaken])
  }
  api.subscribe((state, before) => {
    if (state.loadId !== before.loadId) letGo(() => true)
  })

  return {
    // Initial state
    project: saved.project,
    filePath: saved.filePath,
    loadId: 0,
    openingView: null,
    savedJson: null,
    isModified: saved.isModified,
    ...(saved.project && !saved.isModified && unchanged(saved.project)),
    recentProjects: [],
    bakeResults: new Map(),
    bakeStatus: new Map(),
    bakeReasons: new Map(),

    // ── Settings mutations ──

    updateSettings: (patch) => {
      set((state) => {
        if (!state.project) return state
        const settings = { ...state.project.settings, ...patch }
        return changed({ ...state.project, settings }, state.savedJson)
      })
    },

    updateGridfinity: (config) => {
      set((state) => {
        if (!state.project) return state
        return changed({ ...state.project, gridfinity: config }, state.savedJson)
      })
    },

    updateBaseplates: (patch) => {
      set((state) => {
        if (!state.project) return state
        const baseplates = { ...state.project.baseplates, ...patch }
        return changed({ ...state.project, baseplates }, state.savedJson)
      })
    },

    // ── File operations ──

    registerBeforeSave: (cb) => {
      beforeSaveCallbacks.add(cb)
      return () => {
        beforeSaveCallbacks.delete(cb)
      }
    },

    saveProject: (targetPath) =>
      saveWith((project, filePath) =>
        window.api.project.save(project, targetPath ?? filePath ?? undefined)
      ),

    saveProjectAs: () =>
      saveWith((project, filePath) =>
        window.api.project.save(project, undefined, filePath ?? undefined)
      ),

    loadProject: async (targetPath) => {
      try {
        const result = await window.api.project.load(targetPath)
        if (result.success && result.data) {
          const project = repairProject(result.data.project)
          set({
            project,
            filePath: result.data.filePath,
            loadId: get().loadId + 1,
            ...unchanged(project),
            bakeResults: new Map(),
            bakeStatus: new Map(),
            bakeReasons: new Map()
          })
          // From before bins had a size limit: opened as it is, and said so.
          const large = project.layoutSnapshot.groups.filter(({ metadata }) =>
            overBinLimits(metadata)
          )
          if (large.length > 0) {
            notifyOverBinLimits(large.map((group) => storedName(group.metadata) ?? 'Bin'))
          }
          return true
        } else {
          if (result.reason !== 'cancelled') notifyOpenFailed(result.reason, result.error)
          return false
        }
      } catch (err) {
        notifyOpenFailed(undefined, err instanceof Error ? err.message : undefined)
        return false
      }
    },

    createNewProject: (config) => {
      const limited = limitNewProjectDefaults()
      if (limited.length > 0) notifyDefaultsLimited(limited)
      // A new project starts with the person's saved defaults, or the app's.
      const project = createEmptyProject(
        config?.name ?? 'Untitled project',
        loadNewProjectDefaults()
      )
      if (config?.baseUnit) {
        project.gridfinity.baseUnit = config.baseUnit
        project.gridfinity.gridSpacing = config.baseUnit
        project.layoutSnapshot.gridConfig.size = config.baseUnit
      }
      if (config?.tolerance !== undefined) {
        project.gridfinity.tolerance = config.tolerance
      }
      // After the base unit, which the baseplate's cells are.
      if (config?.space) project.layoutSnapshot = withSpace(project.layoutSnapshot, config.space)
      const loadId = get().loadId + 1
      set({
        project,
        filePath: null,
        loadId,
        openingView: config?.space ? { load: loadId, view: 'space' } : null,
        savedJson: null,
        isModified: true,
        bakeResults: new Map(),
        bakeStatus: new Map(),
        bakeReasons: new Map()
      })
    },

    openExample: (example) => {
      const project = repairProject(example.build())
      const loadId = get().loadId + 1
      set({
        project,
        filePath: null,
        loadId,
        openingView: { load: loadId, view: 'home' },
        // Nothing of the person's is in it yet, so closing it does not ask to save.
        ...unchanged(project),
        bakeResults: new Map(),
        bakeStatus: new Map(),
        bakeReasons: new Map()
      })
    },

    loadRecentProjects: async () => {
      try {
        const result = await window.api.project.getRecent()
        if (result.success && result.data) {
          set({ recentProjects: result.data })
        }
      } catch {
        // Silently ignore
      }
    },

    // ── Export operations ──

    exportSTL: async (stlData, suggestedFilename) => {
      // Browser fallback: when the Electron preload bridge isn't present
      // (e.g. running the renderer at localhost:5173 directly), fall back
      // to a blob download so the export still works for testing.
      if (typeof window === 'undefined' || !window.api?.export?.stl) {
        downloadBlob(stlData, suggestedFilename ?? 'gridfinity-bin.stl', 'model/stl')
        return true
      }
      try {
        const result = await window.api.export.stl(stlData, suggestedFilename)
        if (result.success) {
          if (result.data) notifyExported(fileName(result.data))
          return true
        }
        if (result.reason !== 'cancelled') notifyExportFailed(result.error)
        return false
      } catch (err) {
        notifyExportFailed(err instanceof Error ? err.message : undefined)
        return false
      }
    },

    export3MF: async (data, suggestedFilename) => {
      if (typeof window === 'undefined' || !window.api?.export?.threemf) {
        downloadBlob(data, suggestedFilename ?? 'gridfinity-bin.3mf', 'model/3mf')
        return true
      }
      try {
        const result = await window.api.export.threemf(data, suggestedFilename)
        if (result.success) {
          if (result.data) notifyExported(fileName(result.data))
          return true
        }
        if (result.reason !== 'cancelled') notifyExportFailed(result.error)
        return false
      } catch (err) {
        notifyExportFailed(err instanceof Error ? err.message : undefined)
        return false
      }
    },

    exportBatch: async (files, format) => {
      try {
        const result = await window.api.export.batch(files, format)
        if (result.success) {
          if (result.data) {
            const { directory } = result.data
            const count = result.data.files.length
            notifyExported(
              // A drive or the root folder has no last part to its path.
              `${count} file${count === 1 ? '' : 's'} to ${fileName(directory) || directory}`
            )
          }
          return true
        }
        if (result.reason !== 'cancelled') {
          const written = result.data?.files.length ?? 0
          notifyExportFailed(
            result.error,
            written > 0 ? `${written} of ${files.length}` : undefined
          )
        }
        return false
      } catch (err) {
        notifyExportFailed(err instanceof Error ? err.message : undefined)
        return false
      }
    },

    // ── Layout snapshot ──

    setLayoutSnapshot: (snapshot, options) => {
      set((state) => {
        if (!state.project) return state
        const project = { ...state.project, layoutSnapshot: snapshot }
        if (options?.loaded && !state.isModified) return { project, ...unchanged(project) }
        return changed(project, state.savedJson)
      })
    },

    // ── Bake results ──

    setBakeResult: (binId, result) => {
      set((state) => {
        const next = new Map(state.bakeResults)
        if (result) {
          next.set(binId, result)
        } else {
          next.delete(binId)
        }
        return { bakeResults: next }
      })
    },

    setBakeStatus: (binId, status, reason) => {
      set((state) => {
        const next = new Map(state.bakeStatus)
        const reasons = new Map(state.bakeReasons)
        if (status) {
          next.set(binId, status)
        } else {
          next.delete(binId)
        }
        if (reason) reasons.set(binId, reason)
        else reasons.delete(binId)
        return { bakeStatus: next, bakeReasons: reasons }
      })
    },

    clearAllBakeResults: () => {
      set({ bakeResults: new Map(), bakeStatus: new Map(), bakeReasons: new Map() })
    }
  }
})

// ─── Session persistence subscriber ────────────────────────

useProjectStore.subscribe((state) => {
  try {
    saveSession({
      project: state.project,
      filePath: state.filePath,
      isModified: state.isModified
    })
  } catch {
    // swallow — don't break store subscribers
  }
})

// ─── Public API ─────────────────────────────────────────────

export const useProject = useProjectStore
