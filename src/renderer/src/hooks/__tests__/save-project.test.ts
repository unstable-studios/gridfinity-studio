/**
 * @vitest-environment jsdom
 *
 * What the project store makes of a save that takes a while, as one with a dialog does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectData } from '../../../../shared/types/project'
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

describe('a second save while the first is running', () => {
  /** The names written, and what ends each write. */
  let names: string[]
  let ends: Array<(result: OperationResult<string>) => void>
  const ok = { success: true, data: '/drawer.gfstudio' }
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))
  const store = useProject.getState

  beforeEach(() => {
    names = []
    ends = []
    const save = (project: ProjectData): Promise<OperationResult<string>> =>
      new Promise((resolve) => {
        names.push(project.settings.name)
        ends.push(resolve)
      })
    vi.stubGlobal('api', { project: { save } })
    store().createNewProject({ name: 'One' })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('waits for it, and then writes the project as it is by then', async () => {
    const first = store().saveProject()
    store().updateSettings({ name: 'Two' })
    const second = store().saveProject()
    store().updateSettings({ name: 'Three' })
    await settle()
    expect(names).toEqual(['One'])

    ends[0](ok)
    expect(await first).toBe(true)
    await settle()
    expect(names).toEqual(['One', 'Three'])
    store().updateSettings({ name: 'One' })
    expect(store().isModified, 'back to the first, which is being written over').toBe(true)

    ends[1](ok)
    expect(await second).toBe(true)
    expect(store().isModified).toBe(true)
    store().updateSettings({ name: 'Three' })
    expect(store().isModified).toBe(false)
  })

  it('runs after one that failed, and leaves its mark when canceled', async () => {
    const first = store().saveProject()
    const second = store().saveProjectAs()
    ends[0]({ success: false, error: 'ENOSPC' })
    expect(await first).toBe(false)
    await settle()
    ends[1]({ success: false, reason: 'cancelled' })
    expect(await second).toBe(false)
    expect(store().isModified).toBe(true)
  })

  it('does not write another project that was opened meanwhile', async () => {
    const first = store().saveProject()
    const second = store().saveProject()
    store().createNewProject({ name: 'Other' })
    ends[0](ok)
    expect(await first).toBe(true)
    expect(await second).toBe(false)
    expect(names).toEqual(['One'])
    expect(store()).toMatchObject({ filePath: null, isModified: true })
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
