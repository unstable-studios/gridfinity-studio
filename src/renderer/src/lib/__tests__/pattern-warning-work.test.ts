import { describe, expect, it } from 'vitest'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutPattern } from '@/layout-engine/types'
import { enginePatternWarnings } from '../pattern-edits'

/**
 * An engine with `rows` patterns, each five copies of its own 10 mm pocket, 8 mm apart. Every
 * read of a pocket's id is counted: a layout indexed again for each pattern reads them all.
 */
function engineWithRows(rows: number): { engine: LayoutEngine; idReads: () => number } {
  let reads = 0
  const ids = Array.from({ length: rows }, (_, i) => `s${i}`)
  const shapes = ids.map((own) => ({
    get id() {
      reads++
      return own
    },
    groupId: null
  }))
  const patterns = ids.map((sourceId, i): LayoutPattern => ({
    id: `p${i}`,
    sourceId,
    groupId: null,
    axes: [
      {
        direction: { x: 1, y: 0 },
        count: 5,
        spacing: { mode: 'pitch', value: 8, measure: 'center' }
      }
    ]
  }))
  const engine = {
    getAllShapes: () => shapes,
    getAllGroups: () => [],
    getPatterns: () => patterns,
    getItemGroups: () => [],
    getGridConfig: () => ({ size: 42 }),
    getTolerance: () => 0.25,
    getShapeBounds: () => ({ minX: 0, minY: 0, maxX: 10, maxY: 10 })
  } as unknown as LayoutEngine
  return { engine, idReads: () => reads }
}

describe('enginePatternWarnings', () => {
  it('reads each pocket a fixed number of times, however many patterns there are', () => {
    const few = engineWithRows(10)
    const many = engineWithRows(200)

    expect(enginePatternWarnings(few.engine).size).toBe(10)
    expect(enginePatternWarnings(many.engine).size).toBe(200)
    expect(many.idReads() / 200).toBe(few.idReads() / 10)
  })
})
