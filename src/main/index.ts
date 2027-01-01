import { app, shell, BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'path'
import { readFileSync, writeFileSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { autoUpdater } from 'electron-updater'
import log from 'electron-log/main'
import { UPDATE_CHANNELS } from '../shared/types/updates'
import { createUpdateController } from './update-controller'
import icon from '../../resources/icon.png?asset'
import {
  saveProject,
  loadProject,
  validateProjectData,
  newProject,
  getRecentProjects
} from './project-handler'
import { exportSTL, export3MF, exportBatch } from './export-handler'
import { openSvg } from './import-handler'
import { guardUnsavedWork, mayReplaceProject, settleUnsavedWork } from './close-guard'
import { atLeastMinimum, minimumWindowSize, pageToGrowTo } from './window-size'
import { CLOSE_GUARD_CHANNELS } from '../shared/types/close-guard'
import type { BatchExportFile, ExportFormat } from '../shared/types/export'
import type { ProjectData } from '../shared/types/project'

// macOS labels its app menu items ("About ...", "Quit ...") with the app's name, which
// defaults to the package name. The data folder is derived from the name too, so fix it
// in place before renaming.
if (process.platform === 'darwin') {
  app.setPath('userData', app.getPath('userData'))
  app.setName('Gridfinity Studio')
}

interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
  isMaximized: boolean
}

function getBoundsPath(): string {
  return join(app.getPath('userData'), 'window-bounds.json')
}

function loadWindowBounds(): WindowBounds | null {
  try {
    const data = readFileSync(getBoundsPath(), 'utf-8')
    return JSON.parse(data) as WindowBounds
  } catch {
    return null
  }
}

function saveWindowBounds(bounds: WindowBounds): void {
  try {
    writeFileSync(getBoundsPath(), JSON.stringify(bounds))
  } catch {
    // Silently ignore write errors
  }
}

function isVisibleOnDisplay(bounds: WindowBounds): boolean {
  const rect = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
  const matched = screen.getDisplayMatching(rect)
  // Check that at least part of the window is on a visible display
  const displayBounds = matched.bounds
  return (
    bounds.x < displayBounds.x + displayBounds.width &&
    bounds.x + bounds.width > displayBounds.x &&
    bounds.y < displayBounds.y + displayBounds.height &&
    bounds.y + bounds.height > displayBounds.y
  )
}

function createWindow(): void {
  const saved = loadWindowBounds()

  const defaults = {
    width: 1280,
    height: 800
  }

  // A size saved smaller than the page may be opens at the smallest it may be.
  const bounds = atLeastMinimum(saved && isVisibleOnDisplay(saved) ? saved : defaults)

  const mainWindow = new BrowserWindow({
    ...bounds,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  // The page is never smaller than its minimum. `width`, `height` and a window's smallest size
  // are of the window with its frame, which is only known once the window is made: the
  // smallest window is the smallest page and that frame, and a page the bounds left smaller is
  // grown. Again when it is about to show, for a platform that gives the frame only then.
  const keepPageAtLeastMinimum = (): void => {
    const page = mainWindow.getContentSize()
    const least = minimumWindowSize(mainWindow.getSize(), page)
    mainWindow.setMinimumSize(least.width, least.height)
    const grown = pageToGrowTo(page)
    if (grown) mainWindow.setContentSize(grown.width, grown.height)
  }
  keepPageAtLeastMinimum()

  if (saved?.isMaximized) {
    mainWindow.maximize()
  }

  guardUnsavedWork(mainWindow)

  // Save bounds on close
  mainWindow.on('close', () => {
    const isMaximized = mainWindow.isMaximized()
    const currentBounds = mainWindow.getBounds()
    saveWindowBounds({
      x: currentBounds.x,
      y: currentBounds.y,
      width: currentBounds.width,
      height: currentBounds.height,
      isMaximized
    })
  })

  mainWindow.on('ready-to-show', () => {
    keepPageAtLeastMinimum()
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.unstablestudios.gridfinity-studio')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  // Project IPC handlers
  ipcMain.handle(
    'project:save',
    async (event, projectData: ProjectData, filePath?: string, suggestedPath?: string) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return { success: false, error: 'No active window' }
      return await saveProject(win, projectData, filePath, suggestedPath)
    }
  )

  ipcMain.handle('project:load', async (event, filePath?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { success: false, error: 'No active window' }
    return await loadProject(win, filePath)
  })

  ipcMain.handle('project:validate', async (_, projectData: unknown) => {
    return validateProjectData(projectData)
  })

  ipcMain.handle('project:new', () => {
    return newProject()
  })

  ipcMain.handle('project:get-recent', async () => {
    return getRecentProjects()
  })

  ipcMain.handle(CLOSE_GUARD_CHANNELS.mayReplaceProject, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    return win ? mayReplaceProject(win) : true
  })

  ipcMain.handle('import:svg', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { success: false, error: 'No active window' }
    return openSvg(win)
  })

  // Export IPC handlers. The save dialog attaches to the window that sent the
  // request; the focused window can be null when another app has focus.
  ipcMain.handle('export:stl', async (event, stlData: ArrayBuffer, suggestedName?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { success: false, error: 'No active window' }
    return exportSTL(win, stlData, suggestedName)
  })

  ipcMain.handle('export:3mf', async (event, data: ArrayBuffer, suggestedName?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { success: false, error: 'No active window' }
    return export3MF(win, data, suggestedName)
  })

  ipcMain.handle('export:batch', async (event, files: BatchExportFile[], format: ExportFormat) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { success: false, error: 'No active window' }
    return exportBatch(win, files, format)
  })

  // Update IPC: renderer can read current state and trigger install. Register
  // BEFORE createWindow() so the renderer's mount-time getState() call can't
  // race ahead of `ipcMain.handle` and reject.
  // The updater only does anything in an installed build of a kind that can update
  // itself. `isUpdaterActive` logs each time it is asked, so it is asked once.
  const canUpdate = !is.dev && autoUpdater.isUpdaterActive()
  const updates = createUpdateController({
    // Asking for `autoUpdater` builds the updater, so a build that cannot update gets a
    // stand-in that never reports anything.
    updater: canUpdate
      ? autoUpdater
      : { on: () => undefined, checkForUpdatesAndNotify: () => Promise.resolve(null) },
    active: canUpdate,
    onState: (next) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(UPDATE_CHANNELS.state, next)
      }
    },
    logError: (...args) => log.error(...args)
  })
  ipcMain.handle(UPDATE_CHANNELS.getState, () => updates.state())
  ipcMain.handle(UPDATE_CHANNELS.installNow, () => {
    // Guard: only valid when an update is staged AND we're in a real packaged
    // build. Calling quitAndInstall outside those conditions would be a
    // surprising restart triggered by an exposed IPC channel.
    if (!canUpdate || updates.state().kind !== 'downloaded') return
    // quitAndInstall starts the installer before any window is asked to close, so unsaved
    // work has to be dealt with first.
    void settleUnsavedWork().then((mayClose) => {
      if (mayClose) autoUpdater.quitAndInstall(false, true)
    })
  })

  ipcMain.handle(UPDATE_CHANNELS.check, () => updates.check())

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  // Check for updates on launch and every hour after. electron-updater reads
  // the `publish: github` block from electron-builder.yml, so no extra config
  // needed. Disabled in dev so it doesn't try to fetch a release from GitHub
  // every time we run pnpm dev.
  if (canUpdate) {
    // Route electron-updater's internal logs through electron-log so they
    // land in ~/Library/Logs/Gridfinity Studio/main.log on macOS (the platform
    // equivalent, under gridfinity-studio, elsewhere). Without this, autoUpdater falls back to
    // console.log which is invisible in a packaged Mac app launched from
    // Finder/Spotlight. Only the updater logger and our explicit log.error
    // calls below go through the file — other console.* in main still go to
    // stdout.
    log.initialize()
    log.transports.file.level = 'info'
    autoUpdater.logger = log

    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true

    updates.start()
  }
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
