import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../../../../shared/types/project'
import type { LayoutSnapshotData, ProjectData } from '../../../../shared/types/project'
import { hasUnsavedWork, layoutHasItems } from '../unsaved-work'

type Items = Omit<LayoutSnapshotData, 'version' | 'gridConfig'>

/** One of each kind of item. The type asks for a new kind to be added here. */
const ONE_OF_EACH: { [Kind in keyof Required<Items>]: Pick<Required<Items>, Kind> } = {
  shapes: { shapes: [{} as Items['shapes'][number]] },
  groups: { groups: [{} as Items['groups'][number]] },
  patterns: { patterns: [{} as Items['patterns'][number]] },
  itemGroups: { itemGroups: [{} as Items['itemGroups'][number]] },
  baseplates: { baseplates: [{} as Items['baseplates'][number]] },
  drawer: { drawer: {} as NonNullable<Items['drawer']> }
}
const KINDS = Object.entries(ONE_OF_EACH)

function projectWith(items: Partial<Items>): ProjectData {
  const project = createEmptyProject()
  return { ...project, layoutSnapshot: { ...project.layoutSnapshot, ...items } }
}

describe('layoutHasItems', () => {
  it('finds nothing in a new project', () => {
    expect(layoutHasItems(createEmptyProject().layoutSnapshot)).toBe(false)
  })

  it.each(KINDS)('counts %s', (_, items) => {
    expect(layoutHasItems(projectWith(items).layoutSnapshot)).toBe(true)
  })
})

describe('hasUnsavedWork', () => {
  it('has nothing to lose without a project', () => {
    expect(hasUnsavedWork({ project: null, filePath: null, isModified: false })).toBe(false)
  })

  it('has nothing to lose in a new project with nothing in it', () => {
    const project = createEmptyProject()
    expect(hasUnsavedWork({ project, filePath: null, isModified: true })).toBe(false)
  })

  it.each(KINDS)('has a never-saved project’s %s to lose', (_, items) => {
    const project = projectWith(items)
    expect(hasUnsavedWork({ project, filePath: null, isModified: true })).toBe(true)
  })

  it('has a saved project’s changes to lose, even when everything was deleted', () => {
    const project = createEmptyProject()
    expect(hasUnsavedWork({ project, filePath: '/a.gfstudio', isModified: true })).toBe(true)
  })

  it('has nothing to lose without changes, as in an example just opened', () => {
    const project = projectWith(ONE_OF_EACH.groups)
    expect(hasUnsavedWork({ project, filePath: null, isModified: false })).toBe(false)
  })
})
