/** IPC channels for asking about unsaved work before a window closes or its project is replaced. */
export const CLOSE_GUARD_CHANNELS = {
  /** Renderer to main: whether the window has work that closing would lose. */
  setUnsaved: 'window:set-unsaved',
  /** Renderer to main: whether a field is being typed in, scrolled or scrubbed: not stored yet. */
  setTyping: 'window:set-typing',
  /** Main to renderer: store what those fields hold. */
  finishTyping: 'window:finish-typing',
  /** Renderer to main: that is done, and whether there is unsaved work now. */
  typingFinished: 'window:typing-finished',
  /** Main to renderer: save the project now. */
  saveRequested: 'window:save-before-close',
  /** Renderer to main: whether that save succeeded and left nothing unsaved. */
  saveResult: 'window:save-before-close-result',
  /** Renderer to main: ask about unsaved work before another project takes this one's place. */
  mayReplaceProject: 'window:may-replace-project'
} as const
