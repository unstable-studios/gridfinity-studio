/**
 * @vitest-environment jsdom
 *
 * What the project store makes of a save that takes a while, as one with a dialog does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExampleProject } from '@/lib/example-projects'
import { createEmptyProject } from '../../../../shared/types/project'
import type { ProjectData } from '../../../../shared/types/project'
import type { OperationResult } from '../../../../shared/types/results'
import { notifySaveFailed } from '@/lib/project-notices'
import { useProject } from '../useProject'

vi.mock('@/lib/project-notices', async (original) => ({
  ...(await original<typeof import('@/lib/project-notices')>()),
  notifySaveFailed: vi.fn()
}))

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
    vi.mocked(notifySaveFailed).mockClear()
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

  it('is asked for at once, and goes by what each wrote', async () => {
    const first = store().saveProject()
    store().updateSettings({ name: 'Two' })
    const second = store().saveProject()
    store().updateSettings({ name: 'Three' })
    expect(names).toEqual(['One', 'Two'])

    ends[0](ok)
    expect(await first).toBe(true)
    store().updateSettings({ name: 'One' })
    expect(store().isModified, 'back to the first, which is being written over').toBe(true)

    ends[1](ok)
    expect(await second).toBe(true)
    expect(store().isModified).toBe(true)
    store().updateSettings({ name: 'Two' })
    expect(store().isModified).toBe(false)
  })

  // On a network drive that doesn't answer, say, with the work saved to a local one instead.
  describe.each([
    ['never ends', null],
    ['ends later', ok],
    ['fails later', { success: false, error: 'EIO' }]
  ])('as Save as, when the first %s', (_, late) => {
    it('sets the file and the mark, and the first does not change them', async () => {
      const first = store().saveProject()
      store().updateSettings({ name: 'Two' })
      const second = store().saveProjectAs()
      expect(names, 'asked for at once').toEqual(['One', 'Two'])
      ends[1]({ success: true, data: '/desk.gfstudio' })
      expect(await second).toBe(true)
      const expectSaved = (): void => {
        expect(store()).toMatchObject({ filePath: '/desk.gfstudio', isModified: false })
        store().updateSettings({ name: 'One' })
        expect(store().isModified, 'as the first wrote it').toBe(true)
        store().updateSettings({ name: 'Two' })
        expect(store().isModified, 'as the second did').toBe(false)
      }
      expect(await first, 'what waits for it is let go').toBe(false)
      expectSaved()
      if (!late) return
      ends[0](late)
      await settle()
      expectSaved()
      expect(notifySaveFailed).toHaveBeenCalledTimes(late.success ? 0 : 1)
    })
  })

  it('goes by the first when it is canceled', async () => {
    const first = store().saveProject()
    store().updateSettings({ name: 'Two' })
    const second = store().saveProjectAs()
    ends[0](ok)
    expect(await first).toBe(true)
    ends[1]({ success: false, reason: 'cancelled' })
    expect(await second).toBe(false)
    expect(store()).toMatchObject({ filePath: '/drawer.gfstudio', isModified: true })
    store().updateSettings({ name: 'One' })
    expect(store().isModified).toBe(false)
  })

  it('is not held up by one of a project that is no longer open', async () => {
    void store().saveProject()
    store().openExample({ build: () => createEmptyProject('Other') } as ExampleProject)
    const canceled = store().saveProjectAs()
    ends[1]({ success: false, reason: 'cancelled' })
    expect(await canceled).toBe(false)
    expect(store().isModified, 'nothing was changed').toBe(false)
    const saving = store().saveProjectAs()
    ends[2]({ success: true, data: '/other.gfstudio' })
    expect(await saving).toBe(true)
    expect(store()).toMatchObject({ filePath: '/other.gfstudio', isModified: false })
  })

  it('leaves the mark of one that failed when it is canceled', async () => {
    const first = store().saveProject()
    const second = store().saveProjectAs()
    ends[0]({ success: false, error: 'ENOSPC' })
    expect(await first).toBe(false)
    await settle()
    ends[1]({ success: false, reason: 'cancelled' })
    expect(await second).toBe(false)
    expect(store().isModified).toBe(true)
  })

  it('leaves another project that was opened meanwhile alone', async () => {
    const first = store().saveProject()
    const second = store().saveProject()
    store().createNewProject({ name: 'Other' })
    expect(await first, 'what waits for it is let go').toBe(false)
    expect(await second).toBe(false)
    ends[0](ok)
    ends[1]({ success: false, error: 'EIO' })
    await settle()
    expect(notifySaveFailed, 'the work in it is not saved').toHaveBeenCalledTimes(1)
    expect(names).toEqual(['One', 'One'])
    expect(store()).toMatchObject({ filePath: null, isModified: true })
  })

  // Else the window could close, which can quit the app, in the middle of the second write.
  it('keeps the mark on until both are written, with nothing changed between them', async () => {
    const first = store().saveProject()
    const second = store().saveProject()
    ends[0](ok)
    expect(await first).toBe(true)
    expect(store().isModified).toBe(true)
    ends[1](ok)
    expect(await second).toBe(true)
    expect(store().isModified).toBe(false)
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
