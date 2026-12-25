/**
 * 3MF export utility.
 *
 * Writes a 3MF package from Three.js BufferGeometries, an object for each. A slicer joins triangles
 * by vertex index: without shared vertices it reads every triangle as a separate
 * open surface.
 *
 * Geometry that carries a `SOLID_VERTEX` attribute says which corners are the
 * same vertex of the solid, and is written that way. Two walls that only touch
 * stay separate. Other geometry has its corners joined by position.
 *
 * Spec: https://github.com/3MFConsortium/spec_core/blob/master/3MF%20Core%20Specification.md
 */

import JSZip from 'jszip'
import * as THREE from 'three'

/**
 * Name of the attribute that numbers each vertex by the vertex of the closed solid it belongs
 * to. Vertices with the same number are written as one.
 */
export const SOLID_VERTEX = 'solidVertex'

// ─── Internal helpers ─────────────────────────────────────────────────────────

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`

const RELS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`

/** One object in the file: something a slicer lists, moves and prints on its own. */
export interface ThreeMFObject {
  name: string
  /** Indexed or not. */
  geometry: THREE.BufferGeometry
}

/** How many lines are put together before they are turned into bytes. */
const LINES_AT_ONCE = 1 << 14

/** The sizes in a ZIP file are 32-bit numbers, and JSZip writes no larger ones. */
const ZIP_LIMIT = 0xffffffff

/**
 * Text gathered as bytes. A model of several large plates is longer than the longest string
 * there can be, about 500 million characters.
 */
class TextBytes {
  private readonly parts: Uint8Array[] = []
  private readonly encoder = new TextEncoder()
  private length = 0

  add(text: string): void {
    const bytes = this.encoder.encode(text)
    this.length += bytes.length
    if (this.length > ZIP_LIMIT) throw new RangeError('Too large for a 3MF file')
    this.parts.push(bytes)
  }

  /** `count` lines, each as `line` gives it. */
  addLines(count: number, line: (i: number) => string): void {
    for (let from = 0; from < count; from += LINES_AT_ONCE) {
      const lines: string[] = []
      for (let i = from; i < Math.min(count, from + LINES_AT_ONCE); i++) lines.push(line(i))
      this.add(`${lines.join('\n')}\n`)
    }
  }

  /** All of it. The parts are let go on the way, and nothing can be added after. */
  take(): Uint8Array {
    const all = new Uint8Array(this.length)
    let at = 0
    for (const part of this.parts.splice(0)) {
      all.set(part, at)
      at += part.length
    }
    return all
  }
}

function buildModel(objects: readonly ThreeMFObject[]): Uint8Array {
  const xml = new TextBytes()
  xml.add(`<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
`)
  objects.forEach(({ name, geometry }, i) => {
    xml.add(`    <object id="${i + 1}" type="model" name="${escapeXml(name)}">
      <mesh>
`)
    addMesh(xml, geometry)
    xml.add(`      </mesh>
    </object>
`)
  })
  xml.add(`  </resources>
  <build>
${objects.map((_, i) => `    <item objectid="${i + 1}" />`).join('\n')}
  </build>
</model>`)
  return xml.take()
}

function addMesh(xml: TextBytes, geometry: THREE.BufferGeometry): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!posAttr || posAttr.count === 0) {
    xml.add(`        <vertices />
        <triangles />
`)
    return
  }
  const solidAttr = geometry.getAttribute(SOLID_VERTEX) as THREE.BufferAttribute | undefined
  const { vertices, triangles } = weld(posAttr, geometry.index, solidAttr)
  xml.add('        <vertices>\n')
  xml.addLines(vertices.length, (i) => vertexLine(posAttr, vertices[i]))
  xml.add(`        </vertices>
        <triangles>
`)
  xml.addLines(triangles.length / 3, (i) => {
    const [v1, v2, v3] = [triangles[i * 3], triangles[i * 3 + 1], triangles[i * 3 + 2]]
    return `          <triangle v1="${v1}" v2="${v2}" v3="${v3}" />`
  })
  xml.add('        </triangles>\n')
}

const vertexLine = (at: THREE.BufferAttribute, i: number): string =>
  `          <vertex x="${fmt(at.getX(i))}" y="${fmt(at.getY(i))}" z="${fmt(at.getZ(i))}" />`

/** Two coordinates farther apart than this, in mm, are never written alike. */
const WRITTEN_APART = 2e-6

/** Whether two corners are written as the same position. */
function writtenAlike(at: THREE.BufferAttribute, i: number, j: number): boolean {
  return (
    Math.abs(at.getX(i) - at.getX(j)) < WRITTEN_APART &&
    Math.abs(at.getY(i) - at.getY(j)) < WRITTEN_APART &&
    Math.abs(at.getZ(i) - at.getZ(j)) < WRITTEN_APART &&
    vertexLine(at, i) === vertexLine(at, j)
  )
}

/**
 * Merge corners that are the same vertex and list each triangle by merged vertex.
 * Geometry arrives with corners split for shading, or with no index at all.
 *
 * Without `solidAttr`, corners are the same vertex when they share a position.
 * With it, they are the same vertex when it gives them the same number. Two numbers are also
 * joined where one triangle has both at the same position: that edge has no length, and
 * closing it removes the triangle. Manifold leaves a few of these, at the lip of a bin.
 *
 * A triangle that names a vertex twice is left out.
 */
function weld(
  posAttr: THREE.BufferAttribute,
  index: THREE.BufferAttribute | null,
  solidAttr: THREE.BufferAttribute | undefined
): { vertices: ArrayLike<number>; triangles: Uint32Array } {
  // The corner each written vertex is taken from, and the three vertices of each triangle.
  const vertices: number[] = []
  const written = new Map<string | number, number>()
  const cornerCount = index ? index.count : posAttr.count
  const triangles = new Uint32Array(cornerCount)
  let used = 0
  const source = (corner: number): number => (index ? index.getX(corner) : corner)

  // Solid vertex numbers that were joined, each pointing at the one that stands for it.
  const joined = new Map<number, number>()
  const standsFor = (solid: number): number => {
    let root = solid
    for (let next = joined.get(root); next !== undefined; next = joined.get(root)) root = next
    // Point everything on the way at the root, so a long run of joins stays fast.
    for (let at = solid; at !== root;) {
      const next = joined.get(at)!
      joined.set(at, root)
      at = next
    }
    return root
  }
  if (solidAttr) {
    for (let corner = 0; corner + 2 < cornerCount; corner += 3) {
      const corners = [source(corner), source(corner + 1), source(corner + 2)]
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0]
      ]) {
        if (!writtenAlike(posAttr, corners[a], corners[b])) continue
        const rootA = standsFor(solidAttr.getX(corners[a]))
        const rootB = standsFor(solidAttr.getX(corners[b]))
        if (rootA !== rootB) joined.set(rootB, rootA)
      }
    }
  }

  const vertexAt = (corner: number): number => {
    const i = source(corner)
    const key = solidAttr ? standsFor(solidAttr.getX(i)) : vertexLine(posAttr, i)
    let vertex = written.get(key)
    if (vertex === undefined) {
      vertex = vertices.length
      written.set(key, vertex)
      vertices.push(i)
    }
    return vertex
  }

  for (let corner = 0; corner + 2 < cornerCount; corner += 3) {
    const v1 = vertexAt(corner)
    const v2 = vertexAt(corner + 1)
    const v3 = vertexAt(corner + 2)
    if (v1 === v2 || v2 === v3 || v3 === v1) continue
    triangles[used] = v1
    triangles[used + 1] = v2
    triangles[used + 2] = v3
    used += 3
  }

  return { vertices, triangles: triangles.subarray(0, used) }
}

/** Format a float with up to 6 decimal places, no trailing zeros and no negative zero. */
function fmt(n: number): string {
  return (parseFloat(n.toFixed(6)) + 0).toString()
}

/**
 * Escape the five XML special characters. What XML can't hold at all, such as control
 * characters, is left out: one would make the file unreadable.
 */
function escapeXml(s: string): string {
  return s
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Write objects as a 3MF file: a ZIP with one model in it. */
export async function export3MF(objects: readonly ThreeMFObject[]): Promise<Blob> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES_XML)
  zip.folder('_rels')!.file('.rels', RELS_XML)
  zip.folder('3D')!.file('3dmodel.model', buildModel(objects))

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}
