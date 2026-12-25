import { describe, expect, it } from 'vitest'
import { finishedMesh } from '../bin-csg-builder'

/** Shading at a corner that many triangles share, as on a flat face with many openings. */

/** A closed cone, tip down, under a flat top: `sides` triangles around the tip and as many around the top's middle. */
function cone(sides: number, depth: number): { positions: Float32Array; indices: Uint32Array } {
  const rim = Array.from({ length: sides }, (_, i) => (i / sides) * 2 * Math.PI)
  const positions = new Float32Array([0, 0, 0, 0, 0, -depth, ...rim.flatMap((a) => [1000 * Math.cos(a), 1000 * Math.sin(a), 0])]) // prettier-ignore
  const indices = new Uint32Array(
    rim.flatMap((_, i) => {
      const [here, next] = [2 + i, 2 + ((i + 1) % sides)]
      return [0, here, next, 1, next, here]
    })
  )
  return { positions, indices }
}

describe('normals at a corner of many faces', () => {
  it('are averaged over the faces within the crease angle, as at any corner', () => {
    const { positions, indices, normals } = finishedMesh(cone(200, 1000))
    const faceOf = (t: number): number[] => {
      const [a, b, c] = [0, 1, 2].map((e) => [...positions.subarray((t + e) * 3, (t + e) * 3 + 3)])
      const u = b.map((value, axis) => value - a[axis])
      const v = c.map((value, axis) => value - a[axis])
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      return n.map((value) => value / Math.hypot(...n))
    }
    const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    // Every second triangle is one around the tip, which comes first in it.
    const around = Array.from({ length: 200 }, (_, i) => faceOf(i * 6 + 3))
    around.forEach((face, i) => {
      const near = around.filter((other) => dot(face, other) >= Math.cos(Math.PI / 6))
      expect(near.length).toBeGreaterThan(1)
      const sum = [0, 1, 2].map((axis) => near.reduce((total, other) => total + other[axis], 0))
      const at = indices[i * 6 + 3] * 3
      const expected = sum.map((value) => value / Math.hypot(...sum))
      expect(dot([...normals.subarray(at, at + 3)], expected)).toBeGreaterThan(0.9999)
    })
  })

  it('take no longer for each face the more of them there are', () => {
    const { normals } = finishedMesh(cone(200_000, 5))
    expect([...normals.subarray(0, 3)]).toEqual([0, 0, 1])
  })
})
