/**
 * @vitest-environment jsdom
 */
import 'vitest-canvas-mock'

// jsdom doesn't provide ResizeObserver — stub it
globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import Konva from 'konva'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { LayoutEngine } from '../interface'
import type { LayoutShape } from '../types'
import { createLayoutEngine } from '../create-engine'
import { konvaShapeBounds } from '../konva-shape-bounds'
import { arrangeTarget } from '../arrange-target'
import { alignMoves, distributeMoves } from '../arrange'
import type { AlignMode } from '../arrange'
import { referenceOffset, REFERENCE_POINTS } from '../position-frame'

function makeContainer(): HTMLDivElement {
  const div = document.createElement('div')
  Object.defineProperty(div, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(div, 'clientHeight', { value: 600, configurable: true })
  document.body.appendChild(div)
  return div
}

const base = {
  fill: '#cccccc',
  stroke: '#000000',
  strokeWidth: 1,
  groupId: null
}

function circle(id: string, x: number, y: number, rotation = 0, rx = 20, ry = rx): LayoutShape {
  return { ...base, id, type: 'circle', x, y, radiusX: rx, radiusY: ry, rotation }
}

function rect(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  rotation = 0,
  cornerRadius?: number
): LayoutShape {
  return { ...base, id, type: 'rect', x, y, width, height, rotation, cornerRadius }
}

const S = Math.SQRT1_2

describe('getShapeBounds of turned shapes', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = makeContainer()
    engine = createLayoutEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  function size(id: string): { w: number; h: number } {
    const b = engine.getShapeBounds(id)!
    return { w: b.maxX - b.minX, h: b.maxY - b.minY }
  }

  it('a circle turned 45° keeps a box as wide as the circle', () => {
    engine.addShape(circle('c', 100, 100, 45))
    const b = engine.getShapeBounds('c')!
    expect(b.minX).toBeCloseTo(80, 6)
    expect(b.maxX).toBeCloseTo(120, 6)
    expect(b.minY).toBeCloseTo(80, 6)
    expect(b.maxY).toBeCloseTo(120, 6)
  })

  it('a turned triangle has the box around its three corners', () => {
    // A right triangle 30 wide and 40 tall; its position is the center of its box, so its
    // corners are (-15, -20), (15, -20) and (-15, 20) from it. Turned 45° clockwise on
    // screen, (x, y) goes to ((x - y) / √2, (x + y) / √2).
    engine.addShape({
      ...base,
      id: 't',
      type: 'polygon',
      x: 100,
      y: 100,
      rotation: 45,
      points: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 0, y: 40 }
      ]
    })
    const b = engine.getShapeBounds('t')!
    expect(b.minX).toBeCloseTo(100 - 35 * S, 6)
    expect(b.maxX).toBeCloseTo(100 + 35 * S, 6)
    expect(b.minY).toBeCloseTo(100 - 35 * S, 6)
    // The turned 30 × 40 box would reach 100 + 35/√2 here.
    expect(b.maxY).toBeCloseTo(100 + 5 * S, 6)
  })

  it('a turned path has the box around its outline, curves included', () => {
    // A disc of radius 20 around the path's origin: turned, its box stays 40 wide.
    const pathData = 'M20 0A20 20 0 0 1 -20 0A20 20 0 0 1 20 0Z'
    engine.addShape({ ...base, id: 'p', type: 'svgPath', x: 100, y: 100, rotation: 45, pathData })
    const b = engine.getShapeBounds('p')!
    expect(b.minX).toBeCloseTo(80, 1)
    expect(b.maxX).toBeCloseTo(120, 1)
    expect(b.minY).toBeCloseTo(80, 1)
    expect(b.maxY).toBeCloseTo(120, 1)
  })

  it('a turned ellipse has the box around its outline', () => {
    engine.addShape(circle('e', 100, 100, 45, 30, 10))
    // Each half-side is √((30² + 10²) / 2), not (30 + 10) / √2.
    const half = Math.sqrt((30 * 30 + 10 * 10) / 2)
    expect(size('e').w).toBeCloseTo(2 * half, 6)
    expect(size('e').h).toBeCloseTo(2 * half, 6)
  })

  it('a turned rounded rectangle has the box around its rounded corners', () => {
    engine.addShape(rect('r', 100, 100, 40, 20, 45, 5))
    // The corner centers are 15 × 5 from the middle, turned, plus the radius.
    expect(size('r').w).toBeCloseTo(2 * (20 * S + 5), 6)
    expect(size('r').h).toBeCloseTo(2 * (20 * S + 5), 6)
  })

  it('a turned sharp rectangle keeps the box around its turned corners', () => {
    engine.addShape(rect('r', 100, 100, 40, 20, 45))
    expect(size('r').w).toBeCloseTo(60 * S, 6)
    expect(size('r').h).toBeCloseTo(60 * S, 6)
  })

  it('a scaled and turned ellipse has the box around its scaled outline', () => {
    engine.addShape({ ...circle('e', 100, 100, 30, 20, 10), scaleX: 2 })
    // Scaled to radii 40 and 10, then turned 30°: each half-side is √((r₁ cos)² + (r₂ sin)²).
    const cos = Math.cos(Math.PI / 6)
    const sin = Math.sin(Math.PI / 6)
    expect(size('e').w).toBeCloseTo(2 * Math.hypot(40 * cos, 10 * sin), 6)
    expect(size('e').h).toBeCloseTo(2 * Math.hypot(40 * sin, 10 * cos), 6)
  })
})

describe('arranging a turned circle', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = makeContainer()
    engine = createLayoutEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  type Places = Record<string, { x: number; y: number }>

  /**
   * Where the shapes end up after `arrange`, with the circle `c` turned by `rotation`. The
   * rectangle `d` sits between it and `b`, so where it goes depends on the circle's box too.
   */
  function arranged(rotation: number, arrange: (ids: string[]) => void): Places {
    for (const s of engine.getAllShapes()) engine.removeShape(s.id)
    engine.addShape(rect('a', 40, 60, 20, 30))
    engine.addShape(circle('c', 110, 140, rotation))
    engine.addShape(rect('d', 160, 170, 10, 10))
    engine.addShape(rect('b', 220, 200, 30, 20))
    arrange(['a', 'c', 'd', 'b'])
    return Object.fromEntries(engine.getAllShapes().map((s) => [s.id, { x: s.x, y: s.y }]))
  }

  function expectSamePlaces(turned: Places, plain: Places): void {
    for (const id of ['a', 'c', 'd', 'b']) {
      expect(turned[id].x).toBeCloseTo(plain[id].x, 6)
      expect(turned[id].y).toBeCloseTo(plain[id].y, 6)
    }
  }

  function align(mode: AlignMode) {
    return (ids: string[]): void => {
      const target = arrangeTarget(engine, ids, 0)!
      engine.translateShapes(alignMoves(target.boxes, mode))
    }
  }

  for (const mode of ['left', 'right', 'top', 'bottom'] as const) {
    it(`aligns its ${mode} edge as if it were not turned`, () => {
      expectSamePlaces(arranged(45, align(mode)), arranged(0, align(mode)))
    })
  }

  it('distributes it as if it were not turned', () => {
    const distribute = (ids: string[]): void => {
      const target = arrangeTarget(engine, ids, 0)!
      engine.translateShapes([
        ...distributeMoves(target.boxes, 'horizontal'),
        ...distributeMoves(target.boxes, 'vertical')
      ])
    }
    const plain = arranged(0, distribute)
    // The rectangle after the circle moves, so a wrong box for the circle would show.
    expect(plain.d.x).not.toBeCloseTo(160, 3)
    expectSamePlaces(arranged(45, distribute), plain)
  })

  it('shows the same reference points as when it is not turned', () => {
    engine.addShape(circle('plain', 100, 100, 0))
    engine.addShape(circle('turned', 100, 100, 45))
    for (const point of REFERENCE_POINTS) {
      const plain = referenceOffset(
        engine.getShape('plain')!,
        undefined,
        engine.getShapeBounds('plain'),
        point
      )
      const turned = referenceOffset(
        engine.getShape('turned')!,
        undefined,
        engine.getShapeBounds('turned'),
        point
      )
      expect(turned.x).toBeCloseTo(plain.x, 6)
      expect(turned.y).toBeCloseTo(plain.y, 6)
    }
  })
})

describe('getShapeBounds on a zoomed and panned canvas', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = makeContainer()
    engine = createLayoutEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('gives the canvas box of a turned pocket in a bin, whatever the view', () => {
    engine.createGroup({
      id: 'bin',
      x: 0,
      y: 84,
      width: 84,
      height: 84,
      rotation: 0,
      childIds: [],
      style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
      metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
    })
    engine.addShape(rect('r', 40, 40, 40, 20, 45, 5))
    engine.addToGroup('r', 'bin')
    expect(engine.getShape('r')?.groupId).toBe('bin')
    const expected = {
      minX: 40 - (20 * S + 5),
      maxX: 40 + (20 * S + 5),
      minY: 40 - (20 * S + 5),
      maxY: 40 + (20 * S + 5)
    }
    const check = (): void => {
      const b = engine.getShapeBounds('r')!
      for (const key of ['minX', 'maxX', 'minY', 'maxY'] as const) {
        expect(b[key], key).toBeCloseTo(expected[key], 6)
      }
    }

    check()
    engine.zoomTo(2.5, { x: 300, y: 200 })
    engine.panTo(-120, 75)
    check()
  })
})

describe('konvaShapeBounds of a rectangle with odd corner radii', () => {
  const box = (cornerRadius: number | number[]): ReturnType<typeof konvaShapeBounds> => {
    const layer = new Konva.Layer()
    const node = new Konva.Rect({ x: 0, y: 0, width: 40, height: 20, rotation: 45, cornerRadius })
    layer.add(node)
    return konvaShapeBounds(node, layer)
  }

  it('draws a radius that is not a number as a sharp corner, as Konva does', () => {
    const sharp = box(0)
    const odd = box(Number.NaN)
    for (const key of ['minX', 'maxX', 'minY', 'maxY'] as const) {
      expect(odd[key], key).toBeCloseTo(sharp[key], 6)
    }
  })

  it('rounds each corner by its own radius from a list', () => {
    // With all four the same, a list is the same as one number.
    const one = box(5)
    const list = box([5, 5, 5, 5])
    for (const key of ['minX', 'maxX', 'minY', 'maxY'] as const) {
      expect(list[key], key).toBeCloseTo(one[key], 6)
    }
    // Turned 45°, the bottom-left corner is the one furthest left. Rounding only it pulls in
    // the left edge and leaves the right edge where it was.
    expect(box([0, 0, 0, 8]).minX).toBeGreaterThan(box(0).minX)
    expect(box([0, 0, 0, 8]).maxX).toBeCloseTo(box(0).maxX, 6)
    // A list too short for every corner leaves the rest sharp.
    const short = box([5])
    const first = box([5, 0, 0, 0])
    for (const key of ['minX', 'maxX', 'minY', 'maxY'] as const) {
      expect(short[key], key).toBeCloseTo(first[key], 6)
    }
  })
})

describe('rubber-band selection of a turned shape', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = makeContainer()
    engine = createLayoutEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('selects a turned circle by the circle, not the corners of its turned box', () => {
    // Radius 20 at x 100: the circle reaches x 120, its unturned box turned 45° reaches 128.
    engine.addShape(circle('c', 100, 100, 45))
    engine.zoomTo(2, { x: 200, y: 150 })
    const hits = (x: number): string[] =>
      engine.objectsInRect({ x, y: 95, width: 4, height: 10 }).map((hit) => hit.id)
    expect(hits(122)).toEqual([])
    expect(hits(117)).toEqual(['c'])
  })
})
