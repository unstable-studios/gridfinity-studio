import { app, dialog, ipcMain } from 'electron'
import type { BrowserWindow } from 'electron'
import { CLOSE_GUARD_CHANNELS } from '../shared/types/close-guard'

/** The three answers, in the order the buttons are shown. */
const SAVE = 0
const DISCARD = 1
const CANCEL = 2

/**
 * How long a window stays free to close after the person has agreed to it. Long enough for a
 * quit or an update install to go through. If that never happens, the window goes back to
 * asking, so work done afterwards is not lost.
 */
const AGREED_FOR_MS = 10_000

/** How long the renderer has to store a field still changing. One that hangs must not block closing. */
const TYPING_LIMIT_MS = 2_000

interface Guard {
  /** Ask about unsaved work if there is any. Resolves to whether the window may close. */
  settle: () => Promise<boolean>
  /** The same question before another project takes this one's place. */
  mayReplaceProject: () => Promise<boolean>
}

const guards = new Map<BrowserWindow, Guard>()

/**
 * True from a request to quit until the windows have answered it. A window that holds the
 * quit up for unsaved work quits the app afterwards, instead of only closing itself.
 */
let quitRequested = false

// Cmd+Q, the app menu and the dock all arrive here before the windows are asked to close.
app.on('before-quit', () => {
  quitRequested = true
})

/**
 * Deal with unsaved work in every window, asking where there is some. Resolves to true when
 * every window may close.
 *
 * Call this before anything that closes the windows without giving them a say. Installing an
 * update is one: on Windows and Linux the installer starts, and stops the app, before a
 * window's close event could ask.
 */
export async function settleUnsavedWork(): Promise<boolean> {
  for (const guard of [...guards.values()]) {
    if (!(await guard.settle())) return false
  }
  return true
}

/** Ask about unsaved work in `win`, if there is any, before its project is replaced. */
export async function mayReplaceProject(win: BrowserWindow): Promise<boolean> {
  return guards.get(win)?.mayReplaceProject() ?? true
}

/**
 * Send the renderer a request and wait for its answer. Resolves to null when it crashes,
 * reloads or goes away first, or has not answered within `limitMs`.
 */
function askRenderer(
  win: BrowserWindow,
  request: string,
  reply: string,
  limitMs?: number
): Promise<boolean | null> {
  return new Promise((resolve) => {
    const contents = win.webContents
    const finish = (value: boolean | null): void => {
      clearTimeout(limit)
      ipcMain.off(reply, onReply)
      contents.off('render-process-gone', onGone)
      contents.off('destroyed', onGone)
      contents.off('did-start-navigation', onNavigation)
      resolve(value)
    }
    const onReply = (event: Electron.IpcMainEvent, value: boolean): void => {
      if (event.sender === contents) finish(value === true)
    }
    const onGone = (): void => finish(null)
    const onNavigation = (
      details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>
    ): void => {
      if (details.isMainFrame && !details.isSameDocument) finish(null)
    }
    const limit = limitMs === undefined ? undefined : setTimeout(onGone, limitMs)
    ipcMain.on(reply, onReply)
    contents.once('render-process-gone', onGone)
    contents.once('destroyed', onGone)
    contents.on('did-start-navigation', onNavigation)
    contents.send(request)
  })
}

/**
 * Stop `win` from closing with unsaved work until the person has chosen to save it, drop it
 * or stay. The renderer says whether there is unsaved work; it is the only one that knows.
 */
export function guardUnsavedWork(win: BrowserWindow): void {
  let unsaved = false
  /** A field is being typed in, scrolled or scrubbed, and `unsaved` does not count it yet. */
  let typing = false
  /** The person has agreed to this window closing, for a short while. */
  let agreed = false
  let agreement: ReturnType<typeof setTimeout> | undefined
  /** The question on screen now, so a second request joins it instead of asking twice. */
  let asking: Promise<boolean> | null = null

  const onUnsaved = (event: Electron.IpcMainEvent, value: boolean): void => {
    if (event.sender === win.webContents) unsaved = value === true
  }
  ipcMain.on(CLOSE_GUARD_CHANNELS.setUnsaved, onUnsaved)
  const onTyping = (event: Electron.IpcMainEvent, value: boolean): void => {
    if (event.sender === win.webContents) typing = value === true
  }
  ipcMain.on(CLOSE_GUARD_CHANNELS.setTyping, onTyping)

  const ask = async (): Promise<boolean> => {
    // A minimized window would show the question where nobody can see it.
    if (win.isMinimized()) win.restore()
    win.show()
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: 'Save your changes?',
      detail: 'Changes you don’t save are lost.',
      buttons: ['Save', 'Don’t save', 'Cancel'],
      defaultId: SAVE,
      cancelId: CANCEL,
      // Plain buttons on Windows, where the first two would otherwise be drawn as links.
      noLink: true
    })
    if (response === DISCARD) return true
    // A crashed renderer can't save. Staying open is the only way not to lose the work.
    if (response !== SAVE || win.isDestroyed() || win.webContents.isCrashed()) return false
    const { saveRequested, saveResult } = CLOSE_GUARD_CHANNELS
    return (await askRenderer(win, saveRequested, saveResult)) === true
  }

  /** Whether there is unsaved work, once a field still changing has been stored. */
  const findUnsaved = async (): Promise<boolean> => {
    if (typing) {
      const { finishTyping, typingFinished } = CLOSE_GUARD_CHANNELS
      const found = await askRenderer(win, finishTyping, typingFinished, TYPING_LIMIT_MS)
      typing = false
      // Without an answer the value may be lost, so there is something to ask about.
      unsaved = found ?? true
    }
    return unsaved
  }

  /** Whether the work here may go: at once if there is none, or once the person says so. */
  const mayGo = (): Promise<boolean> => {
    if ((!unsaved && !typing) || win.isDestroyed()) return Promise.resolve(true)
    asking ??= findUnsaved()
      .then((found) => !found || ask())
      .finally(() => {
        asking = null
      })
    return asking
  }

  const settle = async (): Promise<boolean> => {
    if (agreed) return true
    const mayClose = await mayGo()
    // With nothing unsaved the person was not asked, and has agreed to nothing.
    if (mayClose && unsaved) {
      agreed = true
      clearTimeout(agreement)
      agreement = setTimeout(() => {
        agreed = false
      }, AGREED_FOR_MS)
      agreement.unref()
    }
    return mayClose
  }

  // Replacing the project does not agree to the window closing: the next project's work counts.
  guards.set(win, { settle, mayReplaceProject: mayGo })
  win.on('closed', () => {
    guards.delete(win)
    ipcMain.off(CLOSE_GUARD_CHANNELS.setUnsaved, onUnsaved)
    ipcMain.off(CLOSE_GUARD_CHANNELS.setTyping, onTyping)
  })

  win.on('close', (event) => {
    if (agreed || (!unsaved && !typing)) {
      quitRequested = false
      return
    }
    // Holding the window open also calls off a quit. Remember it was one.
    event.preventDefault()
    const quitting = quitRequested
    quitRequested = false
    // A close that arrives while the question is up has nothing of its own to carry out.
    if (asking) return
    void settle().then((mayClose) => {
      if (!mayClose || win.isDestroyed()) return
      if (quitting) app.quit()
      else win.close()
    })
  })
}
