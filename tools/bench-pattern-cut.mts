/**
 * Times cutting many pattern copies out of one bin, and measures the solid that comes out.
 * Not run in CI. Every layout is made up here.
 *
 *   pnpm bench:pattern-cut                      100, 1,000 and 10,000 copies of each pocket
 *   pnpm bench:pattern-cut 1000 --only=circle   one size of one pocket
 *   pnpm bench:pattern-cut --json=before.json   also writes the results to a file
 *
 * Each case runs in a process of its own, so one case's memory does not count toward the
 * next. "cpu" is the processor time used, which other work on the machine sways less than
 * the time on the clock. Compare volume, box, open edges and flat triangles before and after
 * a change: they are the exported geometry. "mm off" is how far any point of any copy is from
 * where that pocket, cut alone, has it.
 */
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import type { CSGBinParams, CSGMeshResult } from '../src/renderer/src/lib/bin-csg-builder'
import type { PocketEdge } from '../src/shared/types/project'

type ToVertices = (shape: object) => Float32Array

type FarthestOutOfPlace = (
  mesh: CSGMeshResult,
  alone: CSGMeshResult,
  pockets: CSGBinParams['pockets']
) => number

interface Measured {
  volume: number
  box: number[]
  openEdges: number
  flat: number
}

interface CaseResult extends Measured {
  kind: string
  count: number
  seconds: number
  cpuSeconds: number
  megabytes: number
  triangles: number
  /** How far any point of a pocket is from its place, in mm. Null for copies that merge. */
  outOfPlace: number | null
  skipped: number
  /** Pockets whose edge is cut smaller or left off. */
  edgesLimited: number
}

interface FailedCase {
  kind: string
  count: number
  error: string
}

const DEFAULT_COUNTS = [100, 1000, 10_000]
/** Millimeters between copies' centers. 100 × 100 copies fill most of a 10 × 10 bin. */
const SPACING = 4
const root = fileURLToPath(new URL('..', import.meta.url))

const shape = {
  id: 'pocket',
  x: 0,
  y: 0,
  rotation: 0,
  fill: '',
  stroke: '',
  strokeWidth: 1,
  groupId: 'bin'
}
interface Kind {
  shape: object
  clearance: number
  edge?: PocketEdge
  /** Millimeters between copies' centers, when not `SPACING`. */
  spacing?: number
}
/** Copies that run into each other: 4.5 mm wide, 4 mm apart. */
const overlapping: Kind = {
  shape: { ...shape, type: 'circle', radiusX: 2, radiusY: 2 },
  clearance: 0.25
}
const shapes: Record<string, Kind> = {
  rectangle: { shape: { ...shape, type: 'rect', width: 3, height: 2.5 }, clearance: 0.25 },
  circle: { shape: { ...shape, type: 'circle', radiusX: 1.5, radiusY: 1.5 }, clearance: 0.25 },
  chamfer: {
    shape: { ...shape, type: 'circle', radiusX: 1, radiusY: 1 },
    clearance: 0.25,
    edge: { style: 'chamfer', size: 0.5 }
  },
  fillet: {
    shape: { ...shape, type: 'circle', radiusX: 1, radiusY: 1 },
    clearance: 0.25,
    edge: { style: 'fillet', size: 0.5 }
  },
  overlapping,
  'overlapping-chamfer': { ...overlapping, edge: { style: 'chamfer', size: 0.3 } },
  'overlapping-fillet': { ...overlapping, edge: { style: 'fillet', size: 0.3 } },
  // Copies nearly on one spot.
  stacked: { ...overlapping, spacing: 0.01 },
  'stacked-chamfer': { ...overlapping, spacing: 0.01, edge: { style: 'chamfer', size: 1 } },
  'stacked-fillet': { ...overlapping, spacing: 0.01, edge: { style: 'fillet', size: 1 } }
}

function paramsFor(kind: string, count: number, shapeToPocketVertices: ToVertices): CSGBinParams {
  const { shape, clearance, edge, spacing = SPACING } = shapes[kind]
  const columns = Math.ceil(Math.sqrt(count))
  const pockets = Array.from({ length: count }, (_, i) => ({
    name: 'Pocket copy',
    vertices: shapeToPocketVertices(shape),
    depth: 10,
    clearance,
    ...(edge && { edge }),
    posX: ((i % columns) - (columns - 1) / 2) * spacing,
    posY: (Math.floor(i / columns) - (columns - 1) / 2) * spacing,
    zTop: 42
  }))
  return {
    widthUnits: 10,
    depthUnits: 10,
    heightUnits: 6,
    baseUnit: 42,
    unitHeight: 7,
    tolerance: 0.5,
    hasLip: true,
    magnetHoles: { enabled: true, diameter: 6.5, depth: 2.4 },
    screwHoles: { enabled: false, diameter: 3, depth: 6 },
    pockets
  }
}

/** The solid's volume and box, and its flaws: an edge not used once each way, a flat triangle. */
function measure({ positions: p, indices, solidVertices }: CSGMeshResult): Measured {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    min[i % 3] = Math.min(min[i % 3], p[i])
    max[i % 3] = Math.max(max[i % 3], p[i])
  }
  let volume = 0
  let flat = 0
  // Each edge as one number, sorted: an edge used once each way is there exactly twice, once
  // even and once odd.
  const edges = new Float64Array(indices.length)
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    if (Math.hypot(...n) / 2 < 1e-7) flat++
    volume += (p[a] * n[0] + p[a + 1] * n[1] + p[a + 2] * n[2]) / 6
    for (let e = 0; e < 3; e++) {
      const from = solidVertices[indices[t + e]]
      const to = solidVertices[indices[t + ((e + 1) % 3)]]
      edges[t + e] = (Math.min(from, to) * 2 ** 25 + Math.max(from, to)) * 2 + (from < to ? 1 : 0)
    }
  }
  edges.sort()
  let openEdges = 0
  for (let i = 0; i < edges.length;) {
    const edge = Math.floor(edges[i] / 2)
    let end = i
    while (end < edges.length && Math.floor(edges[end] / 2) === edge) end++
    if (end - i !== 2 || edges[i] === edges[i + 1]) openEdges++
    i = end
  }
  return { volume, box: [...min, ...max], openEdges, flat }
}

async function runCase(kind: string, count: number): Promise<CaseResult> {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': `${root}/src/renderer/src` } }
  })
  const { buildBinCSG } = await server.ssrLoadModule('/src/renderer/src/lib/bin-csg-builder.ts')
  const { shapeToPocketVertices } = await server.ssrLoadModule(
    '/src/renderer/src/lib/pocket-vertices.ts'
  )
  const places = await server.ssrLoadModule('/src/renderer/src/lib/__tests__/pocket-places.ts')
  const farthestOutOfPlace: FarthestOutOfPlace = places.farthestOutOfPlace
  const manifold = await (await import('manifold-3d')).default()
  manifold.setup()
  // Warm up, so a small case does not mostly time the first run of the code.
  buildBinCSG(paramsFor(kind, 4, shapeToPocketVertices), manifold)

  const params = paramsFor(kind, count, shapeToPocketVertices)
  const cpu = process.cpuUsage()
  const start = performance.now()
  const mesh = buildBinCSG(params, manifold)
  const seconds = (performance.now() - start) / 1000
  const { user, system } = process.cpuUsage(cpu)
  const megabytes = process.resourceUsage().maxRSS / 1024
  await server.close()
  const alone = buildBinCSG({ ...params, pockets: [params.pockets[0]] }, manifold)
  return {
    kind,
    count,
    seconds,
    cpuSeconds: (user + system) / 1e6,
    megabytes,
    triangles: mesh.indices.length / 3,
    skipped: mesh.skippedPockets.length,
    edgesLimited: mesh.edgeLimits.length,
    // Infinity, for points missing or left over, is not a number in JSON.
    outOfPlace:
      /^(overlapping|stacked)/.test(kind)
        ? null
        : Math.min(farthestOutOfPlace(mesh, alone, params.pockets), Number.MAX_VALUE),
    ...measure(mesh)
  }
}

function printRow(result: CaseResult | FailedCase): void {
  if ('error' in result) {
    console.log(`${result.kind.padEnd(20)} ${String(result.count).padStart(7)}  ${result.error}`)
    return
  }
  console.log(
    [
      result.kind.padEnd(20),
      String(result.count).padStart(6),
      `${result.seconds.toFixed(2)} s`.padStart(10),
      `cpu ${result.cpuSeconds.toFixed(2)} s`.padStart(13),
      `${Math.round(result.megabytes)} MB`.padStart(8),
      `${result.triangles} triangles`.padStart(18),
      `${result.volume.toFixed(2)} mm³`.padStart(15),
      `${result.openEdges} open`,
      `${result.flat} flat`,
      ...(result.edgesLimited > 0 ? [`${result.edgesLimited} edges limited`] : []),
      result.outOfPlace === null
        ? 'merged'
        : result.outOfPlace === Number.MAX_VALUE
          ? 'wrong points'
          : `${result.outOfPlace.toFixed(4)} mm off`,
      `box ${result.box.map((n) => n.toFixed(3)).join(' ')}`
    ].join(' ')
  )
}

const args = process.argv.slice(2)
const option = (name: string): string | undefined =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1]

if (option('case')) {
  const [kind, count] = option('case')!.split(':')
  const result = await runCase(kind, Number(count))
  console.log(`result ${JSON.stringify(result)}`)
} else {
  const counts = args.filter((arg) => !arg.startsWith('--')).map(Number)
  const kinds = option('only')?.split(',') ?? Object.keys(shapes)
  const limitMinutes = Number(option('minutes') ?? 10)
  console.log(
    `${os.hostname()}: ${os.cpus()[0].model}, ${os.cpus().length} cores, load ${os.loadavg()[0].toFixed(1)}, Node ${process.version}`
  )
  const results: Array<CaseResult | FailedCase> = []
  for (const kind of kinds) {
    for (const count of counts.length > 0 ? counts : DEFAULT_COUNTS) {
      const child = spawnSync(
        process.execPath,
        ['--max-old-space-size=12000', fileURLToPath(import.meta.url), `--case=${kind}:${count}`],
        { encoding: 'utf8', timeout: limitMinutes * 60_000, maxBuffer: 2 ** 26 }
      )
      const line = child.stdout?.split('\n').find((text) => text.startsWith('result '))
      const result: CaseResult | FailedCase = line
        ? JSON.parse(line.slice('result '.length))
        : {
            kind,
            count,
            error:
              (child.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT'
                ? `stopped after ${limitMinutes} min`
                : `failed: ${child.stderr.trim().split('\n').slice(-5).join(' ')}`
          }
      results.push(result)
      printRow(result)
    }
  }
  const json = option('json')
  if (json) writeFileSync(json, `${JSON.stringify(results, null, 2)}\n`)
}
