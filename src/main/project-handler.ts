import { app, dialog } from 'electron'
import type { BrowserWindow } from 'electron'
import { readFile, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import { createEmptyProject } from '../shared/types/project'
import type { ProjectData } from '../shared/types/project'
import { validateProject, formatValidationErrors } from '../shared/validation/project-validator'
import { bringUpToDate } from '../shared/validation/migrations'
import { CURRENT_SCHEMA_VERSION } from '../shared/types/project'
import type { OperationResult } from '../shared/types/results'

/**
 * Maximum number of recent project paths to track
 */
const MAX_RECENT_PROJECTS = 10

/**
 * Persist recent project paths to a JSON file in the app's userData directory.
 * Path is lazily resolved to avoid calling app.getPath() before app is ready.
 */
let _recentFilePath: string | null = null
function getRecentFilePath(): string {
  if (!_recentFilePath) {
    _recentFilePath = join(app.getPath('userData'), 'recent-projects.json')
  }
  return _recentFilePath
}

async function loadRecentFromDisk(): Promise<string[]> {
  try {
    const data = await readFile(getRecentFilePath(), 'utf-8')
    const parsed: unknown = JSON.parse(data)
    if (Array.isArray(parsed) && parsed.every((p) => typeof p === 'string')) {
      return parsed as string[]
    }
  } catch {
    // File doesn't exist yet or is corrupt — start fresh
  }
  return []
}

async function saveRecentToDisk(paths: string[]): Promise<void> {
  try {
    await writeFile(getRecentFilePath(), JSON.stringify(paths), 'utf-8')
  } catch {
    // Best-effort — don't crash if userData is unwritable
  }
}

/** The last task for each key that has one, settled once that has ended either way. */
const lastTasks = new Map<string, Promise<void>>()

/** Run `task` once those asked for before with the same key have ended. Others don't wait. */
async function inTurn(key: string, task: () => Promise<void>): Promise<void> {
  const run = (lastTasks.get(key) ?? Promise.resolve()).then(task)
  const ended = run.catch(() => {})
  lastTasks.set(key, ended)
  try {
    await run
  } finally {
    if (lastTasks.get(key) === ended) lastTasks.delete(key)
  }
}

let recentProjectPaths: string[] = []
let recentLoaded = false

/**
 * Ensure recent projects are loaded from disk (once).
 */
async function ensureRecentLoaded(): Promise<void> {
  if (!recentLoaded) {
    recentProjectPaths = await loadRecentFromDisk()
    recentLoaded = true
  }
}

/**
 * Add a file path to the recent projects list
 * Deduplicates and caps at MAX_RECENT_PROJECTS
 */
function addToRecentProjects(filePath: string): Promise<void> {
  return inTurn('recent projects', async () => {
    await ensureRecentLoaded()
    recentProjectPaths = [filePath, ...recentProjectPaths.filter((p) => p !== filePath)].slice(
      0,
      MAX_RECENT_PROJECTS
    )
    await saveRecentToDisk(recentProjectPaths)
  })
}

/**
 * Create a new empty project
 */
export function newProject(): OperationResult<ProjectData> {
  return {
    success: true,
    data: createEmptyProject()
  }
}

/**
 * Get the list of recently opened/saved project file paths
 */
export async function getRecentProjects(): Promise<OperationResult<string[]>> {
  await ensureRecentLoaded()
  return {
    success: true,
    data: [...recentProjectPaths]
  }
}

/**
 * Save project to file. The dialog belongs to `win`, so the project can't be edited behind it.
 */
export async function saveProject(
  win: BrowserWindow,
  projectData: ProjectData,
  filePath?: string,
  suggestedPath?: string
): Promise<OperationResult<string>> {
  try {
    // Validate project data before saving
    const validationResult = validateProject(projectData)
    if (!validationResult.valid) {
      return {
        success: false,
        reason: 'invalid',
        error: formatValidationErrors(validationResult.errors)
      }
    }

    // If no file path provided, show save dialog
    let targetPath = filePath
    if (!targetPath) {
      const result = await dialog.showSaveDialog(win, {
        title: 'Save project',
        defaultPath: suggestedPath ?? `${projectData.settings.name}.gfstudio`,
        filters: [
          { name: 'Gridfinity Studio project', extensions: ['gfstudio'] },
          { name: 'JSON files', extensions: ['json'] },
          { name: 'All files', extensions: ['*'] }
        ]
      })

      if (result.canceled || !result.filePath) {
        return { success: false, reason: 'cancelled' }
      }

      targetPath = result.filePath
    }

    // What is written is in the current format, so it carries the current version whatever
    // the project in memory says. Then the modified time.
    const dataToSave: ProjectData = {
      ...projectData,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      settings: {
        ...projectData.settings,
        modifiedAt: new Date().toISOString()
      }
    }

    // Two writes to one file at once could leave it with either, or with parts of both. Another
    // file doesn't wait, so work can be saved elsewhere while a network drive doesn't answer.
    // The next write starts only when this save is done: else it could fail, and say so, before
    // this one says that the file is good. Upper and lower case can be the same file.
    const savedPath = targetPath
    await inTurn(resolve(savedPath).toLowerCase(), async () => {
      await writeFile(savedPath, JSON.stringify(dataToSave, null, 2), 'utf-8')
      await addToRecentProjects(savedPath)
    })

    return {
      success: true,
      data: savedPath
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/**
 * Load project from file. The dialog belongs to `win`, as for saving.
 */
export async function loadProject(
  win: BrowserWindow,
  filePath?: string
): Promise<OperationResult<{ project: ProjectData; filePath: string }>> {
  try {
    // If no file path provided, show open dialog
    let targetPath = filePath
    if (!targetPath) {
      const result = await dialog.showOpenDialog(win, {
        title: 'Open project',
        filters: [
          { name: 'Gridfinity Studio project', extensions: ['gfstudio'] },
          { name: 'JSON files', extensions: ['json'] },
          { name: 'All files', extensions: ['*'] }
        ],
        properties: ['openFile']
      })

      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, reason: 'cancelled' }
      }

      targetPath = result.filePaths[0]
    }

    // Read file
    const fileContent = await readFile(targetPath, 'utf-8')

    // Parse JSON
    let projectData: unknown
    try {
      projectData = JSON.parse(fileContent)
    } catch (parseError) {
      return {
        success: false,
        reason: 'invalid',
        error: parseError instanceof Error ? parseError.message : String(parseError)
      }
    }

    // Convert a file from an earlier format, before checking it against the current one.
    const upToDate = bringUpToDate(projectData)
    if (!upToDate.ok) {
      return { success: false, reason: upToDate.reason, error: upToDate.detail }
    }
    projectData = upToDate.project

    // Validate project data
    const validationResult = validateProject(projectData)
    if (!validationResult.valid) {
      return {
        success: false,
        reason: validationResult.errors.every((e) => e.overLimit) ? 'over-limits' : 'invalid',
        error: formatValidationErrors(validationResult.errors)
      }
    }

    await addToRecentProjects(targetPath)

    return {
      success: true,
      data: { project: projectData as ProjectData, filePath: targetPath }
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/**
 * Validate project data
 */
export function validateProjectData(projectData: unknown): OperationResult {
  const validationResult = validateProject(projectData)

  if (!validationResult.valid) {
    return {
      success: false,
      error: formatValidationErrors(validationResult.errors)
    }
  }

  return {
    success: true
  }
}
