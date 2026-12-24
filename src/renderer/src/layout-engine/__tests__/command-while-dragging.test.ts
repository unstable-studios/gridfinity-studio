/**
 * @vitest-environment jsdom
 *
 * A command given in the middle of a drag or a resize: the drag is called off before the command
 * reads the layout. Konva's own drags are driven here, through the
 * window's mouse events.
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
import Konva from 'konva'
import { joinBins, planJoin } from '@/lib/join-bins'
import { callOffDragOnCommand } from '../call-off-drag'
import { KonvaEngine } from '../konva-engine'
import type { LayoutGroup, LayoutShape, LayoutSnapshot } from '../types'

/** A 2×2 bin whose lower-left corner is at (x, 84). */
function makeBin(id: string, x: number): LayoutGroup {
  return {
    id,
    x,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: 'rgba(96, 165, 250, 0.05)', stroke: '#60a5fa', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: 'Bin' }
  }
}

/** A 10 by 10 pocket at world (x, 40). */
function makeRect(id: string, x: number): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y: 40,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#bbbbbb',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null
  } as LayoutShape
}

describe('a command in the middle of a drag', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  let stop: () => void
  let changes: number
  let start: LayoutSnapshot
  let pointer = { x: 0, y: 0 }

  const stage = (): Konva.Stage => Konva.stages.at(-1)!
  const node = (id: string): Konva.Node => stage().findOne((n: Konva.Node) => n.id() === id)!
  /** The handles of bins and shapes. The baseplates have their own, in a layer below. */
  const transformer = (): Konva.Transformer =>
    stage().find<Konva.Transformer>('Transformer').at(-1)!
  const mouse = (type: string): void => {
    window.dispatchEvent(new MouseEvent(type, { clientX: pointer.x, clientY: pointer.y }))
  }
  const moveBy = (dx: number, dy = 0): void => {
    const scale = stage().scaleX()
    pointer = { x: pointer.x + dx * scale, y: pointer.y + dy * scale }
    mouse('mousemove')
  }
  const drag = (id: string, dx: number): void => {
    pointer = node(id).getAbsolutePosition()
    stage().setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
    node(id).startDrag()
    moveBy(dx / 2)
    moveBy(dx / 2)
    expect(engine.toSnapshot()).not.toEqual(start)
  }
  /** Take hold of the lower-right handle of what is selected, and pull it out. */
  const resize = (dx: number): void => {
    const handles = transformer()
    const anchor = handles.findOne<Konva.Rect>('.bottom-right')!
    pointer = anchor.getAbsolutePosition()
    stage().setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
    anchor.fire('mousedown', { evt: { button: 0 }, target: anchor })
    moveBy(dx / 2, dx / 2)
    moveBy(dx / 2, dx / 2)
    expect(handles.isTransforming()).toBe(true)
    expect(engine.toSnapshot()).not.toEqual(start)
  }
  const release = (): void => {
    moveBy(3)
    mouse('mouseup')
  }
  const press = (key: string): void => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  }
  const outlines = (): number => stage().find('.__resizeOverlay').length

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
    stop = callOffDragOnCommand(engine)
    engine.createGroup(makeBin('left', 0))
    engine.createGroup(makeBin('right', 126))
    // In the gap between the bins, and beside them.
    engine.addShape(makeRect('between', 105))
    engine.addShape(makeRect('beside', 300))
    start = engine.toSnapshot()
    changes = 0
    for (const event of ['shapeMoved', 'shapeResized', 'groupMoved', 'groupResized'] as const) {
      engine.on(event, () => changes++)
    }
  })

  afterEach(() => {
    stop()
    engine.dispose()
    container.remove()
  })

  it('is given the layout as it was before the drag', () => {
    engine.select(['left', 'between'])
    drag('left', 30)
    let seen: LayoutSnapshot | undefined
    document.body.addEventListener('keydown', () => (seen = engine.toSnapshot()), { once: true })
    press('c')
    expect(seen).toEqual(start)
    release()
    expect(engine.toSnapshot()).toEqual(start)
    expect(changes).toBe(0)
  })

  it('joins the bins where they were, with the pocket that was between them', () => {
    engine.select(['left', 'right', 'between'])
    drag('left', 30)
    document.body.addEventListener(
      'keydown',
      () => {
        const plan = planJoin(engine, ['left', 'right'], 42)
        if (plan?.kind === 'join') joinBins(engine, plan, {}, () => 'joined')
      },
      { once: true }
    )
    press('j')
    release()

    expect(engine.getAllGroups()).toHaveLength(1)
    const joined = engine.getGroup('joined')!
    expect(joined).toMatchObject({ x: 0, y: 84, width: 210, height: 84, childIds: ['between'] })
    expect(engine.getShapeBounds('between')!.minX).toBeCloseTo(100, 6)
  })

  it('leaves the drag going for a key that only changes how it snaps', () => {
    engine.select(['beside'])
    drag('beside', -10)
    for (const key of ['Shift', 'Control', 'Alt', 'Meta']) press(key)
    expect(node('beside').isDragging()).toBe(true)
    mouse('mouseup')
    expect(engine.getShape('beside')!.x).toBeCloseTo(290, 6)
    expect(changes).toBe(1)
  })

  it('leaves it to be dropped when letting go over a menu that is fading out makes a click', () => {
    engine.select(['beside'])
    drag('beside', -10)
    document.body.click()
    mouse('mouseup')
    expect(engine.getShape('beside')!.x).toBeCloseTo(290, 6)
    expect(changes).toBe(1)
  })

  it('leaves the drag going for a change the person did not make', () => {
    engine.select(['beside'])
    drag('beside', -10)
    engine.setGroupWarnings(['left'])
    engine.setGroupDecorations('left', [])
    engine.setThemeColors({ background: '#000000', grid: '#111111', gridOrigin: '#222222' })
    engine.setUnitHeight(6)
    engine.toSnapshot()
    expect(node('beside').isDragging()).toBe(true)
  })

  it('puts back a bin being resized', () => {
    engine.select(['left'])
    resize(20)
    expect(outlines()).toBe(1)
    press('c')
    expect(engine.toSnapshot()).toEqual(start)
    expect(outlines()).toBe(0)
    expect(node('left').opacity()).toBe(1)
    release()
    expect(engine.toSnapshot()).toEqual(start)
    expect(changes).toBe(0)
    expect(engine.getSelectedIds()).toEqual(['left'])
  })

  it('puts back a shape being resized, and it can be resized after', () => {
    engine.select(['beside'])
    resize(20)
    press('c')
    release()
    expect(engine.toSnapshot()).toEqual(start)
    expect(changes).toBe(0)

    resize(20)
    mouse('mouseup')
    expect(engine.getShape('beside')).toMatchObject({ width: expect.closeTo(30, -1) })
    expect(changes).toBe(1)
  })

  it('takes the outline of a resize away with a bin that is deleted', () => {
    engine.select(['left'])
    resize(20)
    engine.clearSelection()
    engine.removeGroup('left')
    release()
    expect(outlines()).toBe(0)
  })

  it('takes the outline of a resize away when the layout is replaced', () => {
    engine.select(['left'])
    resize(20)
    engine.loadSnapshot(start)
    release()
    expect(outlines()).toBe(0)
    expect(engine.toSnapshot()).toEqual(start)
    expect(changes).toBe(0)
  })
})
