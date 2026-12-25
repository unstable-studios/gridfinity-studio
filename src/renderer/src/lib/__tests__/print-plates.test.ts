// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import Module from 'manifold-3d'
import * as THREE from 'three'
import type { BakeResult } from '@/hooks/useProject'
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { build3MFArrayBuffer, combineBakedMeshes, placementsFromPlate } from '../export-baked'
import { binFootprint } from '../print-bed'
import type { PrintBed } from '../print-bed'
import {
  DEFAULT_PLATE_SPACING,
  loadPlateSpacing,
  partInScene,
  planPlates,
  plateCorners,
  savePlateSpacing
} from '../print-plates'
import type { PlatePart, PlatePlan, PlateSpacing } from '../print-plates'

/** Numbers that look random and are the same on every run. */
function randomNumbers(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
}

const part = (id: string, width: number, depth: number): PlatePart => ({ id, width, depth })
const none: PlateSpacing = { margin: 0, gap: 0 }

/** Every part once, on a plate or named as too large. */
function expectEachOnce(parts: PlatePart[], plan: PlatePlan): void {
  const listed = [...plan.plates.flat().map((p) => p.id), ...plan.unplaced.map((p) => p.id)]
  expect(listed.sort()).toEqual(parts.map((p) => p.id).sort())
}

describe('planPlates', () => {
  it('starts another plate when one is full, and centers what is on each', () => {
    const parts = ['a', 'b', 'c'].map((id) => part(id, 60, 40))
    const plan = planPlates(parts, { width: 100, depth: 100 }, { margin: 5, gap: 4 })
    expect(plan.plates).toEqual([
      [
        { id: 'a', x: 50, y: 28, turned: false },
        { id: 'b', x: 50, y: 72, turned: false }
      ],
      [{ id: 'c', x: 50, y: 50, turned: false }]
    ])
    expect(plan.unplaced).toEqual([])
  })

  it('turns parts only when that saves a plate', () => {
    const bed = { width: 100, depth: 60 }
    // Two of these fit side by side as drawn: nothing to gain.
    const standing = planPlates([part('a', 40, 60), part('b', 40, 60)], bed, none)
    expect(standing.plates.flat().map((p) => p.turned)).toEqual([false, false])
    // One is 60 wide, so the other only fits beside it turned.
    const mixed = planPlates([part('a', 60, 40), part('b', 40, 60)], bed, none)
    expect(mixed.plates).toHaveLength(1)
    const saved = planPlates([part('a', 60, 40), part('b', 60, 40)], bed, none)
    expect(saved.plates).toHaveLength(1)
    expect(saved.plates[0].some((p) => p.turned)).toBe(true)
  })

  it('turns a part that fits no other way, beside parts that stay as drawn', () => {
    const plan = planPlates(
      [part('long', 40, 90), part('small', 40, 20)],
      { width: 100, depth: 60 },
      none
    )
    expect(plan.plates).toHaveLength(1)
    const byId = new Map(plan.plates[0].map((p) => [p.id, p.turned]))
    expect(byId.get('long')).toBe(true)
    expect(byId.get('small')).toBe(false)
  })

  it('names what is too large, with the margin it would fit with', () => {
    const bed = { width: 210, depth: 250 }
    const plan = planPlates(
      [part('huge', 260, 100), part('snug', 209.5, 41.5), part('ok', 41.5, 41.5)],
      { ...bed, depth: 209.6 },
      { margin: 2, gap: 2 }
    )
    expect(plan.unplaced).toEqual([
      { id: 'huge', fitsMargin: null },
      { id: 'snug', fitsMargin: 0.2 }
    ])
    expect(plan.plates.flat().map((p) => p.id)).toEqual(['ok'])
    // The margin it names is one it fits with.
    const again = planPlates([part('snug', 209.5, 41.5)], bed, { margin: 0.2, gap: 2 })
    expect(again.unplaced).toEqual([])
  })

  it('offers the widest margin a bin fits with, at every tolerance, or none when none works', () => {
    const next = randomNumbers(735)
    let offered = 0
    for (let run = 0; run < 20_000; run++) {
      const tolerance = next(51) / 100
      const units = { widthUnits: 1 + next(8), depthUnits: 1 + next(8) }
      const baseUnit = next(2) === 0 ? 42 : 20 + next(400) / 10
      const footprint = binFootprint(units, { baseUnit, tolerance })
      // Beds near the bin's own size, some of them exactly as it is typed in, "41.6", and some
      // with sizes of many decimals.
      const near = (side: number): number =>
        next(5) === 0 ? Number(side.toFixed(2)) : side + (next(6001) - 600) / 997
      const bed = { width: near(footprint.width), depth: near(footprint.depth) }
      const plan = (margin: number): PlatePlan =>
        planPlates([{ id: 'bin', ...footprint }], bed, { margin, gap: 2 })
      const [left] = plan(20).unplaced
      const where = JSON.stringify({ units, baseUnit, tolerance, bed, left })
      if (left.fitsMargin === null) {
        expect(plan(0).unplaced, where).toHaveLength(1)
        continue
      }
      offered++
      expect(plan(left.fitsMargin).plates, where).toHaveLength(1)
      expect(plan(left.fitsMargin + 0.1).unplaced, where).toHaveLength(1)
      // Clear of the edge by the margin offered, not only by the planner's word.
      const [{ x, y, turned }] = plan(left.fitsMargin).plates[0]
      const across = turned ? footprint.depth : footprint.width
      const along = turned ? footprint.width : footprint.depth
      const clear = Math.min(x, bed.width - x) - across / 2
      const clearAlong = Math.min(y, bed.depth - y) - along / 2
      expect(Math.min(clear, clearAlong), where).toBeGreaterThan(left.fitsMargin - 1e-6)
    }
    expect(offered).toBeGreaterThan(5000)
  })

  it('has no plates for no parts, or when every part is too large', () => {
    const bed = { width: 100, depth: 100 }
    expect(planPlates([], bed, none)).toEqual({ bed, plates: [], unplaced: [] })
    expect(planPlates([part('a', 200, 200)], bed, none).plates).toEqual([])
  })

  it('puts each of 200 parts on one plate, the same way every time', () => {
    const next = randomNumbers(11)
    const parts = Array.from({ length: 200 }, (_, i) =>
      part(`p${i}`, (1 + next(5)) * 42 - 0.5, (1 + next(5)) * 42 - 0.5)
    )
    const bed = { width: 256, depth: 256 }
    const plan = planPlates(parts, bed, DEFAULT_PLATE_SPACING)
    expectEachOnce(parts, plan)
    expect(plan.unplaced).toEqual([])
    expect(planPlates(structuredClone(parts), bed, DEFAULT_PLATE_SPACING)).toEqual(plan)
  })

  it('lays out 200 parts without trying every place', () => {
    const next = randomNumbers(31)
    const parts = Array.from({ length: 200 }, (_, i) =>
      part(`p${i}`, (1 + next(5)) * 42 - 0.5, (1 + next(5)) * 42 - 0.5)
    )
    // Each place tried is checked against the parts already placed with one `find`, or one
    // `every`.
    for (const [side, most] of [
      [256, 10_000],
      [2000, 50_000]
    ]) {
      const checks = [vi.spyOn(Array.prototype, 'find'), vi.spyOn(Array.prototype, 'every')]
      const plan = planPlates(parts, { width: side, depth: side }, DEFAULT_PLATE_SPACING)
      const tried = checks.reduce((sum, check) => sum + check.mock.calls.length, 0)
      for (const check of checks) check.mockRestore()
      expectEachOnce(parts, plan)
      expect(tried).toBeGreaterThan(0)
      expect(tried, `on a ${side} mm bed`).toBeLessThan(most)
    }
  })
})

describe('planPlates on a bed with an excluded corner', () => {
  const excluded = { width: 18, depth: 28 }
  const bare = { width: 256, depth: 256 }
  const bed = { ...bare, excluded }
  const bin = (id: string, widthUnits: number, depthUnits: number): PlatePart => ({
    id,
    ...binFootprint({ widthUnits, depthUnits }, { baseUnit: 42, tolerance: 0.25 })
  })
  const boxesOf = (parts: PlatePart[], plate: PlatePlan['plates'][number]): Box[] =>
    plate.map(({ id, x, y, turned }) => {
      const { width, depth } = parts.find((p) => p.id === id)!
      const [w, d] = turned ? [depth, width] : [width, depth]
      return { minX: x - w / 2, maxX: x + w / 2, minY: y - d / 2, maxY: y + d / 2 }
    })
  /**
   * `boxes` where BambuStudio puts them when it opens a file: the box around all of them in the
   * middle of the bed.
   */
  const opened = (boxes: Box[]): Box[] => {
    const all = boxOf(boxes.flatMap((b) => [[b.minX, b.minY], [b.maxX, b.maxY]])) // prettier-ignore
    const dx = (bed.width - all.minX - all.maxX) / 2
    const dy = (bed.depth - all.minY - all.maxY) / 2
    return boxes.map((b) => ({
      minX: b.minX + dx,
      maxX: b.maxX + dx,
      minY: b.minY + dy,
      maxY: b.maxY + dy
    }))
  }
  /** The least any of `boxes` is from the excluded corner. Below 0, one reaches in. */
  const nearest = (boxes: Box[]): number =>
    Math.min(
      ...boxes.map(({ minX, minY }) => Math.max(minX - excluded.width, minY - excluded.depth))
    )

  it('lays parts that are clear of it out as on any bed', () => {
    const parts = [bin('a', 2, 2), bin('b', 1, 3), bin('c', 5, 1)]
    const plan = planPlates(parts, bed, DEFAULT_PLATE_SPACING)
    expect(plan).toEqual({ ...planPlates(parts, bare, DEFAULT_PLATE_SPACING), bed })
  })

  it('turns a bin that would reach in, and leaves it in the middle', () => {
    // Centered, the front left of 5×5 is at 23.25, 23.25, and of 5×6 at 23.25, 2.25: beside
    // what is excluded. That of 6×5 is at 2.25, 23.25: inside.
    const place = (width: number, depth: number): PlatePlan['plates'][number] =>
      planPlates([bin('a', width, depth)], bed, DEFAULT_PLATE_SPACING).plates[0]
    expect(place(5, 5)).toEqual([{ id: 'a', x: 128, y: 128, turned: false }])
    expect(place(5, 6)).toEqual([{ id: 'a', x: 128, y: 128, turned: false }])
    expect(place(6, 5)).toEqual([{ id: 'a', x: 128, y: 128, turned: true }])
  })

  it('puts what is free on a plate at the front left, before it turns the plate', () => {
    // The first three fill a row at the front, and the last starts another behind it.
    const parts = [part('a', 80, 120), part('b', 80, 120), part('c', 80, 120), part('d', 80, 100)]
    const plan = planPlates(parts, bed, { margin: 2, gap: 2 })
    expect(plan.plates).toHaveLength(1)
    expect(plan.plates[0].map(({ turned }) => turned)).toEqual([false, false, false, false])
    expect(nearest(opened(boxesOf(parts, plan.plates[0])))).toBeGreaterThan(2)
    // Side by side these are 6 units wide, which fits only turned.
    const pair = [bin('e', 3, 5), bin('f', 3, 5)]
    const [turnedPlate, ...more] = planPlates(pair, bed, { margin: 1, gap: 2 }).plates
    expect(more).toEqual([])
    expect(turnedPlate.map(({ turned }) => turned)).toEqual([true, true])
  })

  it('takes four 3×3 bins off one plate, as one of them has to reach in', () => {
    const parts = ['a', 'b', 'c', 'd'].map((id) => bin(id, 3, 3))
    const spacing = { margin: 0, gap: 2 }
    expect(planPlates(parts, bare, spacing).plates).toHaveLength(1)
    const plan = planPlates(parts, bed, spacing)
    expect(plan.plates.map((plate) => plate.length)).toEqual([3, 1])
    for (const plate of plan.plates) {
      expect(nearest(opened(boxesOf(parts, plate)))).toBeGreaterThan(0)
    }
  })

  it('names a part that can’t avoid it, and the margin another would fit with', () => {
    const plan = planPlates([bin('a', 6, 6)], bed, DEFAULT_PLATE_SPACING)
    expect(plan.plates).toEqual([])
    expect(plan.unplaced).toEqual([{ id: 'a', fitsMargin: null }])
    // Clear of it only when moved off center, which it would not stay.
    expect(planPlates([bin('b', 5.5, 6)], bed, none).unplaced).toEqual([
      { id: 'b', fitsMargin: null }
    ])
    // (256 - 211) / 2 leaves 22.5 mm beside the part, 4.5 more than what is excluded.
    const near = part('c', 211, 240)
    expect(planPlates([near], bed, { margin: 5, gap: 0 }).unplaced).toEqual([
      { id: 'c', fitsMargin: 4.4 }
    ])
    expect(planPlates([near], bed, { margin: 4.4, gap: 0 }).plates).toHaveLength(1)
  })

  it('keeps random plates out of it and its margin, whatever the spacing', () => {
    const next = randomNumbers(744)
    let [moved, more] = [0, 0]
    for (let run = 0; run < 3000; run++) {
      const spacing = { margin: next(20) / 2, gap: next(41) / 2 }
      const parts = Array.from({ length: 1 + next(30) }, (_, i) =>
        next(4) === 0
          ? part(`p${i}`, 5 + next(2400) / 10, 5 + next(2400) / 10)
          : bin(`p${i}`, 1 + next(5), 1 + next(5))
      )
      const plan = planPlates(parts, bed, spacing)
      expectEachOnce(parts, plan)
      const where = JSON.stringify({ run, spacing, parts })
      for (const plate of plan.plates) {
        const boxes = boxesOf(parts, plate)
        expectClear(boxes, bed, spacing)
        expect(nearest(boxes), where).toBeGreaterThan(spacing.margin)
        expect(nearest(opened(boxes)), where).toBeGreaterThan(spacing.margin)
      }
      const usual = planPlates(parts, bare, spacing)
      if (usual.plates.length < plan.plates.length) more++
      else if (JSON.stringify(usual.plates) !== JSON.stringify(plan.plates)) moved++
    }
    expect(moved).toBeGreaterThan(50)
    expect(more).toBeGreaterThan(50)
  }, 60_000)

  it('exports plates that BambuStudio finds clear of it: each object, once it is centered', async () => {
    for (const sizes of [['6×5'], ['3×3', '3×3', '3×3', '3×3'], ['3×5', '3×5', '1×1']]) {
      const bins = sizes.map((size, i) => {
        const [widthUnits, depthUnits] = size.split('×').map(Number)
        return binOf(`b${i}`, { widthUnits, depthUnits })
      })
      const plan = planPlates(bins.map(partOf), bed, { margin: 1, gap: 2 })
      expectEachOnce(bins.map(partOf), plan)
      expect(plan.unplaced).toEqual([])
      for (const plate of plan.plates) {
        const meshes = new Map(
          plate.map(({ id }) => [id, bake(bins.find((b) => b.id === id)!)] as const)
        )
        const names = new Map(plate.map(({ id }) => [id, id]))
        const file = await build3MFArrayBuffer(meshes, 'plate', placementsFromPlate(plate), names)
        const objects = await readObjects(file!)
        expect(objects.map(({ name }) => name)).toEqual(plate.map(({ id }) => id))
        // All on the bed: objects at different heights would be taken for parts of one.
        for (const { points } of objects) {
          expect(Math.min(...points.map(([, , z]) => z))).toBeCloseTo(0, 5)
        }
        // The box around an object holds its outline, which is what is checked.
        expect(nearest(opened(objects.map(({ points }) => boxOf(points))))).toBeGreaterThan(0)
      }
    }
  }, 60_000)
})

describe('plate spacing', () => {
  const storeOf = (saved: string | null): Pick<Storage, 'getItem' | 'setItem'> => {
    let value = saved
    return { getItem: () => value, setItem: (_key, next) => void (value = next) }
  }

  it('is kept, and starts at the default', () => {
    const store = storeOf(null)
    expect(loadPlateSpacing(store)).toEqual(DEFAULT_PLATE_SPACING)
    savePlateSpacing({ margin: 0, gap: 7.5 }, store)
    expect(loadPlateSpacing(store)).toEqual({ margin: 0, gap: 7.5 })
  })

  it('goes back to the default for anything unsound', () => {
    for (const saved of ['', 'null', '[]', '{"margin":-1,"gap":"3"}', '{"margin":99}']) {
      expect(loadPlateSpacing(storeOf(saved)), saved).toEqual(DEFAULT_PLATE_SPACING)
    }
  })
})

// ─── Real bins ───────────────────────────────────────────────────

let manifold: unknown

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module
})

type Bin = LayoutGroup & { metadata: BinMetadata }

const config = DEFAULT_GRIDFINITY_CONFIG

function binOf(id: string, metadata: Partial<BinMetadata>): Bin {
  const units = { widthUnits: 1, depthUnits: 1, heightUnits: 2, hasLip: true, ...metadata }
  return {
    id,
    x: 0,
    y: 0,
    // On purpose not the bin's real size: a joined bin's box can be off the grid.
    width: units.widthUnits * config.baseUnit + 3,
    height: units.depthUnits * config.baseUnit + 3,
    metadata: units
  } as unknown as Bin
}

/** A pocket off the middle both ways, so a bin turned the wrong way round shows. */
const pocketOf = (bin: Bin): LayoutShape =>
  ({
    id: `${bin.id}-pocket`,
    type: 'rect',
    x: (bin.metadata.widthUnits * config.baseUnit) / 2 - 12,
    y: (bin.metadata.depthUnits * config.baseUnit) / 2 - 15,
    width: 8,
    height: 12,
    rotation: 0,
    groupId: bin.id
  }) as unknown as LayoutShape

const baked = new Map<string, BakeResult['mesh']>()

function bake(bin: Bin): BakeResult {
  const { widthUnits, depthUnits, hasLip, hollow } = bin.metadata
  const key = `${widthUnits}×${depthUnits} ${hasLip} ${hollow}`
  let mesh = baked.get(key)
  if (!mesh) {
    const params = buildBinParams(bin, hollow ? [] : [pocketOf(bin)], config)
    mesh = { ...buildBinCSG(params, manifold), colors: new Float32Array(0) }
    baked.set(key, mesh)
  }
  return { mesh, timestamp: 0, warnings: [] }
}

const partOf = (bin: Bin): PlatePart => ({ id: bin.id, ...binFootprint(bin.metadata, config) })

interface Box {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

type Point = [number, number, number]

/** The objects in an exported 3MF: what a slicer lists, moves and checks on its own. */
async function readObjects(buffer: ArrayBuffer): Promise<{ name: string; points: Point[] }[]> {
  const xml = await (await JSZip.loadAsync(buffer)).file('3D/3dmodel.model')!.async('string')
  return [...xml.matchAll(/<object [^>]*name="([^"]*)"[^]*?<\/object>/g)].map(([object, name]) => ({
    name,
    points: [...object.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map((m): Point => [
      Number(m[1]),
      Number(m[2]),
      Number(m[3])
    ])
  }))
}

/** The vertices of each connected piece of an exported 3MF: one piece for each bin. */
async function readPieces(buffer: ArrayBuffer): Promise<Point[][]> {
  const zip = await JSZip.loadAsync(buffer)
  const xml = await zip.file('3D/3dmodel.model')!.async('string')
  const vertices = [...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map(
    (m): Point => [Number(m[1]), Number(m[2]), Number(m[3])]
  )
  const parent = vertices.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (const m of xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) {
    parent[find(Number(m[1]))] = find(Number(m[2]))
    parent[find(Number(m[2]))] = find(Number(m[3]))
  }
  const pieces = new Map<number, Point[]>()
  vertices.forEach((vertex, i) => {
    const root = find(i)
    const piece = pieces.get(root)
    if (piece) piece.push(vertex)
    else pieces.set(root, [vertex])
  })
  return [...pieces.values()]
}

function boxOf(points: Iterable<readonly number[]>): Box {
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
  for (const [x, y] of points) {
    box.minX = Math.min(box.minX, x)
    box.maxX = Math.max(box.maxX, x)
    box.minY = Math.min(box.minY, y)
    box.maxY = Math.max(box.maxY, y)
  }
  return box
}

function* pointsOf(positions: ArrayLike<number>): Generator<Point> {
  for (let i = 0; i < positions.length; i += 3) {
    yield [positions[i], positions[i + 1], positions[i + 2]]
  }
}

/** Boxes on `bed` inside the margin, and the gap apart. To 1 µm: meshes are 32-bit. */
function expectClear(boxes: Box[], bed: PrintBed, { margin, gap }: PlateSpacing): void {
  const near = 1e-3
  boxes.forEach((a, i) => {
    expect(a.minX).toBeGreaterThanOrEqual(margin - near)
    expect(a.minY).toBeGreaterThanOrEqual(margin - near)
    expect(a.maxX).toBeLessThanOrEqual(bed.width - margin + near)
    expect(a.maxY).toBeLessThanOrEqual(bed.depth - margin + near)
    for (const b of boxes.slice(i + 1)) {
      const apart = Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minY - a.maxY, a.minY - b.maxY)
      expect(apart).toBeGreaterThanOrEqual(gap - near)
    }
  })
}

/** Points to 1 µm, whatever order they come in. */
const pointKeys = (points: Iterable<readonly number[]>): Set<string> =>
  new Set([...points].map((p) => p.map((n) => (Math.round(n * 100) / 100 + 0).toFixed(2)).join()))

describe('real bins on plates', () => {
  it('takes the room its outline says, lip and all', () => {
    for (const metadata of [
      { widthUnits: 1, depthUnits: 3 },
      { widthUnits: 2, depthUnits: 1, hasLip: false },
      { widthUnits: 3, depthUnits: 2, hollow: true }
    ]) {
      const bin = binOf('b', metadata)
      const box = boxOf(pointsOf(bake(bin).mesh.positions))
      const { width, depth } = partOf(bin)
      expect(box.minX).toBeCloseTo(-width / 2, 3)
      expect(box.maxX).toBeCloseTo(width / 2, 3)
      expect(box.minY).toBeCloseTo(-depth / 2, 3)
      expect(box.maxY).toBeCloseTo(depth / 2, 3)
    }
  })

  it('exports the plates as planned: every bin once, clear of the rest and of the edge', async () => {
    const next = randomNumbers(5)
    let turned = 0
    for (let run = 0; run < 6; run++) {
      const bed = { width: 130 + next(100), depth: 130 + next(100) }
      const spacing = { margin: next(8) / 2, gap: next(8) / 2 }
      const bins = Array.from({ length: 4 + next(8) }, (_, i) =>
        binOf(`b${i}`, {
          widthUnits: 1 + next(3),
          depthUnits: 1 + next(4),
          hasLip: next(2) === 1,
          hollow: next(3) === 0
        })
      )
      const plan = planPlates(bins.map(partOf), bed, spacing)
      expectEachOnce(bins.map(partOf), plan)

      for (const plate of plan.plates) {
        const meshes = new Map(
          plate.map(({ id }) => [id, bake(bins.find((bin) => bin.id === id)!)] as const)
        )
        const file = await build3MFArrayBuffer(meshes, 'plate', placementsFromPlate(plate))
        const pieces = await readPieces(file!)
        expect(pieces).toHaveLength(plate.length)
        expectClear(pieces.map(boxOf), bed, spacing)

        // Each part's own vertices are in the file, where the plan puts them.
        const written = pieces.map(pointKeys)
        for (const { id, x, y, turned: isTurned } of plate) {
          if (isTurned) turned++
          const expected = pointKeys(
            [...pointsOf(meshes.get(id)!.mesh.positions)].map(([px, py, pz]) =>
              isTurned ? [x - py, y + px, pz] : [x + px, y + py, pz]
            )
          )
          expect(
            written.some((keys) => [...expected].every((key) => keys.has(key))),
            `${id} is where the plan says`
          ).toBe(true)
        }
      }
    }
    expect(turned, 'some parts were turned').toBeGreaterThan(0)
  }, 60_000)

  it('keeps random plates clear, by the outlines of the real meshes', () => {
    const next = randomNumbers(23)
    for (let run = 0; run < 150; run++) {
      const bed = { width: 100 + next(260), depth: 100 + next(260) }
      const spacing = { margin: next(20) / 2, gap: next(20) / 2 }
      const bins = Array.from({ length: 1 + next(30) }, (_, i) =>
        binOf(`b${i}`, { widthUnits: 1 + next(4), depthUnits: 1 + next(4) })
      )
      const plan = planPlates(bins.map(partOf), bed, spacing)
      expectEachOnce(bins.map(partOf), plan)
      for (const plate of plan.plates) {
        const boxes = plate.map((placed) => {
          const outline = boxOf(
            pointsOf(bake(bins.find((bin) => bin.id === placed.id)!).mesh.positions)
          )
          const { minX, maxX, minY, maxY } = outline
          return placed.turned
            ? {
                minX: placed.x - maxY,
                maxX: placed.x - minY,
                minY: placed.y + minX,
                maxY: placed.y + maxX
              }
            : {
                minX: placed.x + minX,
                maxX: placed.x + maxX,
                minY: placed.y + minY,
                maxY: placed.y + maxY
              }
        })
        expectClear(boxes, bed, spacing)
      }
    }
  }, 60_000)

  it('shows a part where and how it is exported', () => {
    const bin = binOf('b', { widthUnits: 1, depthUnits: 2 })
    const result = bake(bin)
    const bed = { width: 100, depth: 60 }
    const corner = plateCorners(3, bed)[1]
    for (const turned of [false, true]) {
      const placed = { id: 'b', x: 31, y: 22, turned }
      const file = combineBakedMeshes(
        new Map([['b', result]]),
        placementsFromPlate([placed])
      )!.getAttribute('position')
      const { position, rotation } = partInScene(placed, corner)
      const shown = new THREE.Matrix4()
        .makeRotationFromEuler(new THREE.Euler(...rotation))
        .setPosition(...position)
      const vertex = new THREE.Vector3()
      let furthest = 0
      let i = 0
      for (const point of pointsOf(result.mesh.positions)) {
        vertex.set(...point).applyMatrix4(shown)
        // The plate's x is the scene's, its y goes away from the viewer, and its z is up.
        furthest = Math.max(
          furthest,
          Math.abs(vertex.x - corner.x - file.getX(i)),
          Math.abs(corner.z - vertex.z - file.getY(i)),
          Math.abs(vertex.y - file.getZ(i))
        )
        i++
      }
      expect(furthest).toBeLessThan(1e-3)
    }
  })
})

describe('plateCorners', () => {
  it('sets plates out in rows, clear of each other', () => {
    const corners = plateCorners(5, { width: 200, depth: 100 })
    expect(corners.map((c) => c.x)).toEqual([0, 230, 460, 0, 230])
    expect(corners.map((c) => c.z)).toEqual([0, 0, 0, 130, 130])
    expect(plateCorners(0, { width: 200, depth: 100 })).toEqual([])
  })
})
