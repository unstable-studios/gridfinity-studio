/**
 * @vitest-environment jsdom
 *
 * What the project store makes of a save that takes a while, as one with a dialog does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OperationResult } from '../../../../shared/types/results'
import { useProject } from '../useProject'

describe('saving a project', () => {
  /** Ends the save under way: the file is written. */
  let written: () => void
  const save = vi.fn(
    () =>
      new Promise<OperationResult<string>>((resolve) => {
        written = () => resolve({ success: true, data: '/drawer.gfstudio' })
      })
  )

  beforeEach(() => {
    vi.stubGlobal('api', { project: { save } })
    useProject.getState().createNewProject({ name: 'Drawer' })
  })
  afterEach(() => vi.unstubAllGlobals())

  describe.each(['saveProject', 'saveProjectAs'] as const)('%s', (action) => {
    it('marks the project saved when nothing changed meanwhile', async () => {
      const saving = useProject.getState()[action]()
      written()
      expect(await saving).toBe(true)
      expect(useProject.getState()).toMatchObject({
        filePath: '/drawer.gfstudio',
        isModified: false
      })
    })

    it('keeps a change made meanwhile marked as unsaved', async () => {
      const saving = useProject.getState()[action]()
      useProject.getState().updateSettings({ name: 'Bits' })
      written()
      expect(await saving).toBe(true)
      expect(useProject.getState()).toMatchObject({
        filePath: '/drawer.gfstudio',
        isModified: true
      })
    })

    it('leaves a project opened meanwhile alone', async () => {
      const saving = useProject.getState()[action]()
      useProject.getState().createNewProject({ name: 'Other' })
      written()
      await saving
      expect(useProject.getState()).toMatchObject({ filePath: null, isModified: true })
    })
  })
})

describe('a project kept across a reload', () => {
  const KEY = 'gfstudio:session'

  /** The store as the page starts with it, with this session kept. */
  async function reload(isModified: boolean): Promise<typeof useProject> {
    const project = useProject.getState().project
    sessionStorage.setItem(KEY, JSON.stringify({ project, filePath: '/drawer.gfstudio', isModified })) // prettier-ignore
    vi.resetModules()
    return (await import('../useProject')).useProject
  }
  /** Whether it is unsaved once its name is changed and changed back. */
  function afterRenamingTwice(store: typeof useProject): boolean {
    store.getState().updateSettings({ name: 'Bits' })
    expect(store.getState().isModified).toBe(true)
    store.getState().updateSettings({ name: 'Drawer' })
    return store.getState().isModified
  }

  beforeEach(() => useProject.getState().createNewProject({ name: 'Drawer' }))
  afterEach(() => sessionStorage.removeItem(KEY))

  it('is what is saved if it had no changes', async () => {
    const store = await reload(false)
    expect(store.getState().isModified).toBe(false)
    expect(afterRenamingTwice(store)).toBe(false)
  })

  it('stays unsaved if it had changes: what is in the file is not known', async () => {
    const store = await reload(true)
    expect(store.getState().isModified).toBe(true)
    expect(afterRenamingTwice(store)).toBe(true)
  })
})
