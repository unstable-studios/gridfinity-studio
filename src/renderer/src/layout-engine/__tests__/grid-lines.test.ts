/**
 * @vitest-environment jsdom
 *
 * Each line of the grid is a shape on the canvas, so a small base unit must not draw them all.
 */
import 'vitest-canvas-mock'
import Konva from 'konva'
import { expect, it, vi } from 'vitest'
import { createLayoutEngine } from '../create-engine'

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

/** Where the upright lines of a grid of this size are, from left to right. */
function uprights(size: number, x = 0): number[] {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const line = vi.spyOn(Konva, 'Line')
  engine.setGridConfig({ size, enabled: true, visible: true, origin: { x, y: 0 } })
  const points = line.mock.calls.map(([config]) => config!.points as number[])
  line.mockRestore()
  engine.dispose()
  return points
    .filter(([x1, , x2]) => x1 === x2)
    .map(([x]) => x)
    .sort((a, b) => a - b)
}

it.each([
  [42, 10.5],
  [4, 1],
  [2, 4],
  [1.65, 4.95],
  [1, 4]
])('draws a grid of %s mm with a line every %s mm', (size, apart) => {
  const lines = uprights(size)
  expect(lines.length).toBeLessThanOrEqual(20_001)
  const first = lines.findIndex((x) => x === 0)
  expect(lines[first + 1]).toBeCloseTo(apart, 6)
})

it('draws the grid from its origin, and marks where positions are measured from', () => {
  const lines = uprights(42, 3)
  const first = lines.findIndex((x) => x >= 0)
  expect(lines[first]).toBe(0)
  const near = lines.slice(first - 1, first + 4).map((x) => Math.round(x * 1e6) / 1e6)
  expect(near).toEqual([-7.5, 0, 3, 13.5, 24])
})
