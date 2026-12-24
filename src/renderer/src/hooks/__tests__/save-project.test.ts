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
