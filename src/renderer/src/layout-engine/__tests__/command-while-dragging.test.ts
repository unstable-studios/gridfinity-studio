/**
 * @vitest-environment jsdom
 *
 * A command given in the middle of a drag or a resize: the drag is called off before the command
 * reads the layout. Konva's own drags are driven here, through the window's mouse events.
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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Konva from 'konva'
import { joinBins, planJoin } from '@/lib/join-bins'
import { addPendingCommit } from '@/lib/pending-commits'
import { splitBin } from '@/lib/split-bin'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { callOffDragOnCommand } from '../call-off-drag'
import { KonvaEngine } from '../konva-engine'
import type { LayoutGroup, LayoutPattern, LayoutShape, LayoutSnapshot } from '../types'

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

const ROW: LayoutPattern = {
  id: 'row',
  sourceId: 'between',
  groupId: null,
  axes: [
    {
      direction: { x: 1, y: 0 },
      count: 3,
      spacing: { mode: 'pitch', value: 20, measure: 'center' }
    }
  ]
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
  /** Take hold of a handle of what is selected, and pull it by this much. */
  const pull = (handle: string, dx: number, dy: number): void => {
    const handles = transformer()
    const anchor = handles.findOne<Konva.Rect>(`.${handle}`)!
    pointer = anchor.getAbsolutePosition()
    stage().setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
    anchor.fire('mousedown', { evt: { button: 0 }, target: anchor })
    moveBy(dx / 2, dy / 2)
    moveBy(dx / 2, dy / 2)
    expect(handles.isTransforming()).toBe(true)
    expect(engine.toSnapshot()).not.toEqual(start)
  }
  const resize = (by: number): void => pull('bottom-right', by, by)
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

  it('leaves the drag going for a key that is no command', () => {
    engine.select(['beside'])
    drag('beside', -10)
    const keys = ['AudioVolumeUp', 'MediaPlayPause', 'BrightnessDown', 'PrintScreen', 'ScrollLock']
    for (const key of [...keys, 'Fn', 'MicrophoneToggle']) press(key)
    expect(node('beside').isDragging()).toBe(true)
    press('Escape')
    expect(node('beside').isDragging()).toBe(false)
    expect(engine.toSnapshot()).toEqual(start)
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

  describe('with a handle pulled past the opposite edge', () => {
    const PAST: Array<[string, number, number]> = [
      ['middle-right', -200, 0],
      ['middle-left', 200, 0],
      ['top-center', 0, 200],
      ['bottom-right', -200, -200],
      ['top-left', 200, 200]
    ]
    const other = { rotation: 0, fill: '#bbbbbb', stroke: '#000000', strokeWidth: 1, y: 40 }
    /** One of each kind of shape that isn't the same mirrored, and a divider. */
    const SHAPES = [
      { ...other, id: 'path', type: 'svgPath', x: 400, groupId: null, pathData: 'M0 0H12V6Z' },
      {
        ...other,
        id: 'polygon',
        type: 'polygon',
        x: 450,
        groupId: null,
        points: [
          { x: -5, y: -5 },
          { x: 8, y: -5 },
          { x: -5, y: 9 }
        ]
      },
      { ...other, id: 'ellipse', type: 'circle', x: 500, groupId: null, radiusX: 8, radiusY: 4 }
    ] as LayoutShape[]

    beforeEach(() => {
      // Off the middle of its bin, so a bin that is turned shows it somewhere else.
      engine.addShape(makeRect('pocket', 20))
      engine.addToGroup('pocket', 'left')
      for (const shape of SHAPES) engine.addShape(shape)
      start = engine.toSnapshot()
      changes = 0
    })

    it.each(PAST)('puts back a bin, by its %s handle', (handle, dx, dy) => {
      const place = engine.getShapeBounds('pocket')
      const attrs = { ...node('left').getAttrs() }
      engine.select(['left'])
      pull(handle, dx, dy)
      press('Escape')
      expect(engine.toSnapshot()).toEqual(start)
      release()
      expect(engine.toSnapshot()).toEqual(start)
      expect(engine.getShapeBounds('pocket')).toEqual(place)
      expect(node('left').getAttrs()).toEqual(attrs)
      expect(changes).toBe(0)
    })

    it.each(PAST)('never turns a bin let go there, by its %s handle', (handle, dx, dy) => {
      const place = engine.getShapeBounds('pocket')!
      engine.select(['left'])
      pull(handle, dx, dy)
      mouse('mouseup')
      const { rotation, width, height } = engine.getGroup('left')!
      expect(rotation).toBe(0)
      // A side that wasn't pulled keeps its size.
      expect(width).toBe(dx === 0 ? 84 : 126)
      expect(height).toBe(dy === 0 ? 84 : 126)
      const now = engine.getShapeBounds('pocket')
      expect(now?.minX).toBeCloseTo(place.minX, 6)
      expect(now?.minY).toBeCloseTo(place.minY, 6)
    })

    it.each(['pocket', 'beside', 'path', 'polygon', 'ellipse'])('puts back the %s', (id) => {
      for (const [handle, dx, dy] of PAST) {
        engine.select([id])
        pull(handle, dx, dy)
        press('Escape')
        release()
        expect(engine.toSnapshot()).toEqual(start)
      }
      expect(changes).toBe(0)
    })

    it('puts back several shapes at once', () => {
      engine.select(['pocket', 'beside', 'path', 'polygon'])
      pull('bottom-right', -900, -200)
      press('Escape')
      release()
      expect(engine.toSnapshot()).toEqual(start)
      expect(changes).toBe(0)
    })

    it('still mirrors a shape let go there', () => {
      engine.select(['polygon'])
      pull('middle-right', -60, 0)
      mouse('mouseup')
      const { points, rotation } = engine.getShape('polygon') as Extract<
        LayoutShape,
        { type: 'polygon' }
      >
      expect(rotation).toBeCloseTo(-180, 6)
      expect(Math.max(...points.map((point) => point.y))).toBeLessThan(6)
    })
  })

  it('puts the frame of several shapes back with them when a turn is called off', () => {
    engine.select(['between', 'beside'])
    const frame = (): unknown => {
      const frame = transformer()
      return [frame.x(), frame.y(), frame.width(), frame.height(), frame.rotation()]
    }
    const before = frame()
    pull('rotater', 90, 60)
    expect(transformer().rotation()).not.toBe(0)
    press('Escape')
    release()
    expect(engine.toSnapshot()).toEqual(start)
    expect(frame()).toEqual(before)
  })

  describe('with something else selected in the middle of it, as a right-click does', () => {
    beforeEach(() => {
      expect(engine.addPattern(ROW)).toBe(true)
      start = engine.toSnapshot()
    })

    it.each<[string, string[], string[]]>([
      ['nothing', [], []],
      ['a pocket', ['beside'], []],
      ['the pattern', ['row'], []],
      ['its pocket still', ['between'], ['between']]
    ])('draws the pocket of a pattern as itself only while it is selected: %s', (_, now, shown) => {
      engine.select(['between'])
      expect(node('between').visible()).toBe(true)
      drag('beside', 30)
      engine.select(now)
      press('Escape')
      release()
      expect(engine.toSnapshot()).toEqual(start)
      expect(engine.getSelectedIds()).toEqual(now)
      expect(node('between').visible()).toBe(shown.length > 0)
    })

    it('keeps showing the pocket of a pattern when it is what is selected', () => {
      drag('beside', 30)
      engine.select(['between'])
      press('Escape')
      release()
      expect(node('between').visible()).toBe(true)
    })

    it('leaves the frame of what is selected now as it is', () => {
      engine.addShape(makeRect('one', 340))
      engine.addShape(makeRect('two', 380))
      engine.select(['one', 'two'])
      start = engine.toSnapshot()
      pull('rotater', 90, 60)
      mouse('mouseup')
      start = engine.toSnapshot()
      expect(transformer().rotation()).not.toBe(0)
      drag('beside', 30)
      engine.select(['between', 'one'])
      expect(transformer().rotation()).toBe(0)
      press('Escape')
      release()
      expect(transformer().rotation()).toBe(0)
      expect(engine.toSnapshot()).toEqual(start)
    })
  })

  describe('Esc', () => {
    /** Whether an Esc is marked as handled, so nothing else takes it. */
    const taken = (repeat = false): boolean => {
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        repeat,
        bubbles: true,
        cancelable: true
      })
      document.body.dispatchEvent(escape)
      return escape.defaultPrevented
    }

    it('does only one thing: it calls off a drag or a resize', () => {
      engine.select(['beside'])
      expect(taken()).toBe(false)
      drag('beside', 30)
      expect(taken()).toBe(true)
      expect(taken()).toBe(false)
      release()
      resize(20)
      expect(taken()).toBe(true)
      release()
      expect(engine.toSnapshot()).toEqual(start)
    })

    it('does only that however long it is held', () => {
      expect(taken(true)).toBe(false)
      drag('beside', 30)
      expect([taken(), taken(true), taken(true)]).toEqual([true, true, true])
      // Pressed again, it is another Esc.
      expect([taken(), taken(true)]).toEqual([false, false])
      release()
      expect(engine.toSnapshot()).toEqual(start)
    })

    it('is left for a menu that is open to close on, too', () => {
      const menu = document.body.appendChild(document.createElement('div'))
      menu.setAttribute('role', 'menu')
      menu.dataset.state = 'open'
      drag('beside', 30)
      expect(taken()).toBe(false)
      expect(engine.toSnapshot()).toEqual(start)
      menu.remove()
    })
  })

  it('forgets the length a divider was pulled to, for the next drag of it', () => {
    engine.createGroup({
      ...makeBin('hollow', 420),
      metadata: { ...makeBin('hollow', 420).metadata, hollow: true }
    })
    engine.addShape({ ...makeRect('wall', 460), type: 'divider', length: 30, thickness: 1.2 } as never) // prettier-ignore
    engine.addToGroup('wall', 'hollow')
    start = engine.toSnapshot()
    engine.select(['wall'])
    // Near enough to the bin's side that a longer divider would be moved back from it.
    const moved = (): LayoutShape => {
      drag('wall', 20)
      mouse('mouseup')
      return engine.getShape('wall')!
    }
    const from = engine.getShape('wall')!.x
    const undisturbed = moved()
    expect(undisturbed.x - from).toBeCloseTo(20, 6)
    engine.loadSnapshot(start)
    engine.select(['wall'])
    pull('middle-right', 20, 0)
    press('Escape')
    release()
    expect(engine.toSnapshot()).toEqual(start)
    expect(moved()).toEqual(undisturbed)
  })

  // This passes on main too, on purpose. It holds that an Esc after the first of two items is
  // dropped doesn't take the drop back while its undo step stays (#782). What is left is that the
  // second item stays drawn where it was dragged (#874), which this doesn't look at.
  it('leaves a finished drop as it is when a second finger still holds another item', () => {
    const finger = (identifier: number, x: number, y: number): void => {
      const touches = [{ identifier, clientX: x, clientY: y }]
      stage().setPointersPositions({ touches, changedTouches: touches })
    }
    finger(1, 300, 40)
    node('beside').startDrag()
    node('beside').x(330)
    finger(2, 105, 40)
    node('between').startDrag()
    finger(1, 330, 40)
    node('beside').stopDrag()
    const dropped = engine.toSnapshot()
    expect(engine.getShape('beside')!.x).toBeCloseTo(330, 6)
    expect(node('between').isDragging()).toBe(true)
    press('Escape')
    expect(engine.toSnapshot()).toEqual(dropped)
    expect(changes).toBe(1)
    node('between').stopDrag()
  })

  it('puts back a pocket grabbed with its bin and another bin selected', async () => {
    engine.addShape(makeRect('pocket', 20))
    engine.addToGroup('pocket', 'left')
    start = engine.toSnapshot()
    changes = 0
    engine.select(['left', 'right', 'pocket', 'between', 'beside'])
    pointer = node('pocket').getAbsolutePosition()
    stage().setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
    node('pocket').startDrag()
    // The bins start moving one step later than the pocket.
    for (let i = 0; i < 3; i++) {
      moveBy(12, -7)
      await Promise.resolve()
    }
    expect(engine.toSnapshot()).not.toEqual(start)
    press('Escape')
    release()
    expect(engine.toSnapshot()).toEqual(start)
    expect(changes).toBe(0)
  })

  it('is given the layout as it was before the drag when it is a press on a number field', () => {
    const field = document.body.appendChild(document.createElement('div'))
    field.innerHTML = '<div data-numeric-drag><span></span><button></button></div><p></p>'
    const on = (type: string, over: string): void => {
      const init = { bubbles: true, cancelable: true }
      const event = type === 'wheel' ? new WheelEvent(type, init) : new PointerEvent(type, init)
      field.querySelector(over)!.dispatchEvent(event)
    }
    engine.select(['beside'])
    drag('beside', -10)
    const dragged = engine.toSnapshot()
    expect(dragged).not.toEqual(start)
    // A press elsewhere is no command, and the wheel over a field is none any more.
    on('pointerdown', 'p')
    on('wheel', 'button')
    on('wheel', 'span')
    expect(node('beside').isDragging()).toBe(true)
    expect(engine.toSnapshot()).toEqual(dragged)
    // A second pointer on the field's value, where a drag changes the layout step by step.
    on('pointerdown', 'button')
    expect(engine.toSnapshot()).toEqual(start)
    release()
    expect(engine.toSnapshot()).toEqual(start)
  })

  it('is given the layout as it was when the press is on a number field’s label', () => {
    const field = document.body.appendChild(document.createElement('div'))
    field.innerHTML = '<div data-numeric-drag><span></span><button></button></div>'
    engine.select(['beside'])
    drag('beside', -10)
    field.querySelector('span')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(engine.toSnapshot()).toEqual(start)
    release()
    expect(engine.toSnapshot()).toEqual(start)
  })

  it('finds a number that was still changing finished, unless the key is for typing it', () => {
    const finished = vi.fn()
    const withdraw = addPendingCommit(finished)
    const field = document.body.appendChild(document.createElement('input'))
    const key = (on: Element, name: string, init: KeyboardEventInit = {}): void => {
      on.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }))
    }
    // The field's own keys, a key that only changes a step, and Esc, which gives a drag up.
    key(field, '4')
    key(field, 'v', { ctrlKey: true })
    key(document.body, 'Shift')
    key(document.body, 'Escape')
    expect(finished).not.toHaveBeenCalled()
    // Heard on the way down: the command, which hears the key later, reads a finished layout.
    const order: string[] = []
    finished.mockImplementation(() => void order.push('finished'))
    const command = (): void => void order.push('command')
    window.addEventListener('keydown', command)
    key(document.body, 'v', { ctrlKey: true })
    window.removeEventListener('keydown', command)
    expect(order).toEqual(['finished', 'command'])
    withdraw()
    field.remove()
  })

  it('calls the drag off before a number that was still changing is finished', () => {
    let finishedWith: LayoutSnapshot | null = null
    const withdraw = addPendingCommit(() => {
      finishedWith = engine.toSnapshot()
    })
    engine.select(['beside'])
    drag('beside', -10)
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true })
    )
    expect(finishedWith, 'what is recorded is the layout from before the drag').toEqual(start)
    withdraw()
  })

  describe('with no key in it', () => {
    beforeEach(() => stop())

    it.each<[string, () => unknown]>([
      ['a shape added', () => engine.addShape(makeRect('new', 400))],
      ['a shape changed', () => engine.updateShape('between', { rotation: 30 })],
      ['a shape moved', () => engine.translateShapes([{ id: 'between', dx: 5, dy: 0 }])],
      ['a shape put in a bin', () => engine.addToGroup('between', 'right')],
      ['a bin added', () => engine.createGroup(makeBin('new', 420))],
      ['a bin changed', () => engine.updateGroup('right', { x: 168 })],
      ['a bin placed', () => engine.placeGroups([{ id: 'right', x: 168, y: 84 }])],
      ['a pattern added', () => engine.addPattern(ROW)]
    ])('puts what is dragged back before %s', (_, change) => {
      const at = (): unknown => [engine.getGroup('left'), engine.getShape('beside')]
      const before = at()
      engine.select(['left', 'beside'])
      drag('left', 30)
      change()
      expect(at()).toEqual(before)
      release()
      expect(at()).toEqual(before)
      expect(engine.toSnapshot()).not.toEqual(start)
    })

    it('splits the bin where it was', () => {
      engine.addShape(makeRect('pocket', 20))
      engine.addToGroup('pocket', 'left')
      start = engine.toSnapshot()
      const place = engine.getShapeBounds('pocket')!
      engine.select(['left', 'beside'])
      drag('left', 30)
      const pieces = splitBin(engine, 'left', { x: [1], y: [] }, DEFAULT_GRIDFINITY_CONFIG)
      release()
      expect(pieces.map((id) => engine.getGroup(id)!.x)).toEqual([0, 42])
      expect(engine.getShapeBounds('pocket')!.minX).toBeCloseTo(place.minX, 6)
      expect(engine.getShape('beside')).toEqual(start.shapes.find((s) => s.id === 'beside'))
    })

    it('unlocks a pattern where it was', () => {
      engine.addPattern({ ...ROW, sourceId: 'beside' })
      engine.select(['row'])
      node('row').startDrag()
      node('row').x(node('row').x() + 30)
      engine.unlockPattern('row')
      release()
      const xs = engine.getAllShapes().map((shape) => Math.round(shape.x))
      expect(xs.sort((a, b) => a - b)).toEqual([105, 300, 320, 340])
    })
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
