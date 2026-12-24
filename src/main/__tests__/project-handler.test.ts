import { describe, it, expect } from 'vitest'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import type { BrowserWindow } from 'electron'
import { newProject, getRecentProjects, loadProject, validateProjectData } from '../project-handler'
import {
  CURRENT_SCHEMA_VERSION,
  createEmptyProject,
  type LayoutPatternData
} from '../../shared/types/project'

describe('project-handler', () => {
  describe('newProject', () => {
    it('returns success with a valid empty project', () => {
      const result = newProject()

      expect(result.success).toBe(true)
      expect(result.data).toBeDefined()
      expect(result.error).toBeUndefined()
    })

    it('returns project with current schema version', () => {
      const result = newProject()

      expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    })

    it('returns project with default settings', () => {
      const result = newProject()
      const project = result.data!

      expect(project.settings.name).toBe('Untitled project')
      expect(project.settings.units).toBe('mm')
      expect(project.settings.createdAt).toBeTruthy()
      expect(project.settings.modifiedAt).toBeTruthy()
    })

    it('returns project with layout snapshot', () => {
      const result = newProject()
      const project = result.data!

      expect(project.layoutSnapshot).toBeDefined()
      expect(project.layoutSnapshot.shapes).toEqual([])
      expect(project.layoutSnapshot.groups).toEqual([])
    })

    it('returns project with default gridfinity config', () => {
      const result = newProject()
      const project = result.data!

      expect(project.gridfinity.baseUnit).toBe(42)
      expect(project.gridfinity.unitHeight).toBe(7)
      expect(project.gridfinity.magnetHoles).toEqual({
        enabled: true,
        diameter: 6.5,
        depth: 2.4
      })
    })
  })

  describe('getRecentProjects', () => {
    it('returns success with an array', async () => {
      const result = await getRecentProjects()

      expect(result.success).toBe(true)
      expect(Array.isArray(result.data)).toBe(true)
    })

    it('returns a copy of the recent projects list', async () => {
      const result1 = await getRecentProjects()
      const result2 = await getRecentProjects()

      expect(result1.data).not.toBe(result2.data)
      expect(result1.data).toEqual(result2.data)
    })
  })

  describe('validateProjectData', () => {
    it('returns success for a valid project', () => {
      const project = createEmptyProject('Test Project')
      const result = validateProjectData(project)

      expect(result.success).toBe(true)
      expect(result.error).toBeUndefined()
    })

    it('returns failure for null input', () => {
      const result = validateProjectData(null)

      expect(result.success).toBe(false)
      expect(result.error).toBeTruthy()
    })

    it('returns failure for empty object', () => {
      const result = validateProjectData({})

      expect(result.success).toBe(false)
      expect(result.error).toBeTruthy()
    })

    it('returns failure for non-semver schemaVersion', () => {
      const project = createEmptyProject()
      const invalid = { ...project, schemaVersion: 'not-a-version' }
      const result = validateProjectData(invalid)

      expect(result.success).toBe(false)
    })

    it('returns failure for missing settings', () => {
      const result = validateProjectData({ schemaVersion: '0.5.0' })

      expect(result.success).toBe(false)
    })
  })

  describe('loadProject', () => {
    /** Open a project whose loose pocket is patterned along X with these counts and pitch. */
    async function openPatterned(counts: number[], pitch: number) {
      const project = createEmptyProject()
      const pattern: LayoutPatternData = {
        id: 'p',
        sourceId: 'a',
        groupId: null,
        axes: counts.map((count) => ({
          direction: { x: 1, y: 0 },
          count,
          spacing: { mode: 'pitch', value: pitch, measure: 'center' }
        }))
      }
      project.layoutSnapshot = {
        ...project.layoutSnapshot,
        shapes: [
          {
            id: 'a',
            type: 'rect',
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            rotation: 0,
            fill: '#000',
            stroke: '#000',
            strokeWidth: 1,
            groupId: null
          }
        ],
        patterns: [pattern]
      }
      const dir = await mkdtemp(join(tmpdir(), 'gfs-open-'))
      try {
        const path = join(dir, 'patterned.gfstudio')
        await writeFile(path, JSON.stringify(project))
        return await loadProject({} as BrowserWindow, path)
      } finally {
        await rm(dir, { recursive: true })
      }
    }

    it('refuses a sound file whose patterns pass a limit as over the limits', async () => {
      const result = await openPatterned([101, 100], 15)

      expect(result).toMatchObject({ success: false, reason: 'over-limits' })
      expect(result.error).toContain('A pattern holds 10,100 copies. The most is 10,000.')
    })

    it('refuses a file with any other problem as invalid', async () => {
      expect(await openPatterned([3], -1)).toMatchObject({ success: false, reason: 'invalid' })
    })
  })
})
