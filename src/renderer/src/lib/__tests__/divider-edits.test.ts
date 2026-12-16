/**
 * @vitest-environment jsdom
 *
 * Drawing a divider and setting its length, angle and thickness, each one change.
 */
import 'vitest-canvas-mock'

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KonvaEngine } from '@/layout-engine/konva-engine'
import { isBinGroup } from '@/layout-engine/types'
import type { DividerShape, LayoutGroup } from '@/layout-engine/types'
import { describeChange } from '../describe-change'
import { addDivider, dividerBin, placeEnd, type Bin } from '../draw-divider'
import { dividerAdjuster } from '../divider-adjuster'
import { MIN_DIVIDER_THICKNESS } from '../../../../shared/dividers'

const none = { shiftKey: false, ctrlKey: false, metaKey: false }

/** A 2×1 bin covering x from `x` to `x` + 84 and y from 0 to 42. */
function makeBin(id: string, x: number, hollow: boolean): LayoutGroup {
  return {
    id,
    x,
    y: 42,
    width: 84,
    height: 42,
    rotation: 0,
    childIds: [],
    style: { fill: '#000', stroke: '#000', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip: true, hollow, name: id }
  }
}

describe('a divider drawn and edited', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  let hollow: Bin

  const divider = (id: string): DividerShape => engine.getShape(id) as DividerShape

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
    // The inside of the walls is 41 mm either side of the center, and 20 mm above and below.
    engine.setWallInset(1)
    engine.createGroup(makeBin('solid', 0, false))
    engine.createGroup(makeBin('hollow', 200, true))
    const group = engine.getGroup('hollow')!
    if (!isBinGroup(group)) throw new Error('not a bin')
    hollow = group
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('goes in the hollow bin under the pointer, or else the selected one', () => {
    expect(dividerBin(engine, { x: 230, y: 20 })?.id).toBe('hollow')
    expect(dividerBin(engine, { x: 30, y: 20 })).toBeNull()
    expect(dividerBin(engine, { x: 500, y: 20 })).toBeNull()
    engine.select(['hollow'])
    expect(dividerBin(engine, { x: 500, y: 20 })?.id).toBe('hollow')
  })

  it('has its ends snapped to the walls and kept inside them, or at 45° steps with Shift', () => {
    // From the bin's center at (242, 21).
    const nearWall = placeEnd(
      engine,
      hollow,
      { x: 242 + 41 - engine.dividerReach() / 2, y: 21 },
      none
    )
    expect(nearWall.x).toBeCloseTo(41)
    expect(placeEnd(engine, hollow, { x: 400, y: 100 }, none)).toEqual({ x: 41, y: 20 })
    const start = { x: 0, y: 0 }
    const turned = placeEnd(engine, hollow, { x: 252, y: 22 }, { ...none, shiftKey: true }, start)
    expect(turned.y).toBeCloseTo(0)
    expect(turned.x).toBeCloseTo(Math.hypot(10, 1))
  })

  it('is added in its bin as one change, named for it', () => {
    const before = engine.toSnapshot()
    const id = addDivider(engine, hollow, { x: -20, y: 0 }, { x: 20, y: 0 })!
    expect(divider(id)).toMatchObject({ groupId: 'hollow', length: 40 })
    expect(divider(id).metadata?.name).toBe('Divider 1')
    expect(divider(id).x).toBeCloseTo(0)
    expect(describeChange(before, engine.toSnapshot())).toBe('Add Divider 1')
    const second = addDivider(engine, hollow, { x: 0, y: -20 }, { x: 0, y: 20 })!
    expect(divider(second).metadata?.name).toBe('Divider 2')
    expect(engine.getSelectedIds()).toEqual([second])
    // Too short to be a divider: nothing is added.
    expect(addDivider(engine, hollow, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull()
  })

  it('has its thickness kept to what a printer can make, and its length to the walls', () => {
    const id = addDivider(engine, hollow, { x: -10, y: 0 }, { x: 10, y: 0 })!
    const adjuster = dividerAdjuster(engine)
    adjuster.adjust([id], 'thickness', 0.1, 'typed')
    adjuster.commit()
    expect(divider(id).thickness).toBe(MIN_DIVIDER_THICKNESS)
    adjuster.adjust([id], 'length', 500, 'typed')
    adjuster.commit()
    expect(divider(id).length).toBeCloseTo(82)
    adjuster.adjust([id], 'angle', 90, 'typed')
    adjuster.commit()
    // Turned upright, it is cut back to the walls above and below.
    expect(divider(id).rotation).toBe(-90)
    expect(divider(id).length).toBeCloseTo(40)
  })

  it('records a scrub of a field as one change when it ends', () => {
    const id = addDivider(engine, hollow, { x: -10, y: 0 }, { x: 10, y: 0 })!
    const recorded: string[] = []
    engine.on('shapeUpdated', (e) => recorded.push(e.id))
    const before = engine.toSnapshot()
    const adjuster = dividerAdjuster(engine)
    for (const step of [1.2, 1.4, 1.6]) adjuster.adjust([id], 'thickness', step, 'stepped')
    expect(recorded).toEqual([])
    adjuster.commit()
    expect(recorded).toEqual([id])
    expect(divider(id).thickness).toBeCloseTo(1.6)
    expect(describeChange(before, engine.toSnapshot())).toBe('Resize Divider 1')
  })
})
