/**
 * Bake-result → single THREE.BufferGeometry → STL/3MF Blob → IPC for save dialog.
 *
 * Combines every baked mesh into one geometry so a project of several bins and
 * baseplates exports as a single file. They are placed at their 2D layout positions so the
 * export matches what the user designed and what's shown in Preview.
 */
import * as THREE from 'three'
import { exportSTL as exportSTLBlob } from './stl-io'
import { export3MF as export3MFBlob, SOLID_VERTEX } from './threemf-writer'
import type { BakeResult } from '@/hooks/useProject'
import { liftOf } from './export-items'
import type { ExportItem } from './export-items'
import type { PlacedPart } from './print-plates'

/**
 * Position of a baked bin or baseplate in the 2D editor (same coords used to place its
 * mesh in the 3D Preview). When supplied, exported geometry preserves the
 * spatial layout. Without it, they stack at (0, 0) which is wrong for more than one.
 */
export interface MeshPlacement {
  /** Editor centroid x — shifts mesh on the X axis. */
  cx: number
  /** Editor centroid y — shifts mesh on the Z axis (3D depth). */
  cy: number
  /** How far it is raised, for a bin that stands in a baseplate. Absent means not at all. */
  lift?: number
  /** Turned 90° counterclockwise, seen from above, before it is placed. */
  turned?: boolean
}

/** `vectors` turned 90° counterclockwise around the upright axis. */
function quarterTurn(vectors: Float32Array): Float32Array {
  const out = new Float32Array(vectors.length)
  for (let i = 0; i < vectors.length; i += 3) {
    out[i] = -vectors[i + 1]
    out[i + 1] = vectors[i]
    out[i + 2] = vectors[i + 2]
  }
  return out
}

/**
 * Combine all baked meshes into a single BufferGeometry, placing each bin at
 * its layout position. The CSG builder centers each bin's mesh at its own
 * (0, 0), so we translate by the editor centroid to lay them out as designed.
 *
 * `placements`: each item's centroid; missing entries fall back to (0, 0) which
 * is safe only for a single item. Caller (Sidebar / Navbar) is expected
 * to supply this from the LayoutEngine for more than one.
 */
export function combineBakedMeshes(
  bakeResults: Map<string, BakeResult>,
  placements?: Map<string, MeshPlacement>
): THREE.BufferGeometry | null {
  const entries = [...bakeResults.entries()]
  if (entries.length === 0) return null

  const positionsList: Float32Array[] = []
  const normalsList: Float32Array[] = []
  const indicesList: Uint32Array[] = []
  const solidVerticesList: Uint32Array[] = []
  let vertexOffset = 0
  let solidVertexOffset = 0

  for (const [binId, result] of entries) {
    const { positions, normals, indices, solidVertices } = result.mesh
    const place = placements?.get(binId)
    const dx = place?.cx ?? 0
    // Editor +y is screen-down; in the 3D scene we map that to +Z (away).
    // Match the same mapping here so STL/3MF positions match Preview.
    const dz = place?.cy ?? 0
    const lift = place?.lift ?? 0
    const turned = place?.turned ?? false

    const shifted = new Float32Array(positions.length)
    for (let i = 0; i < positions.length; i += 3) {
      // CSG geometry is built in XY (Manifold). The Preview rotates the
      // group -90° around X so original-Y maps to world +Z. Apply the
      // same baked-frame translation: +cx on X, -cy on Y (since the export
      // STL is in the CSG/Manifold frame, not the Three.js post-rotation
      // frame). dz is the editor y; in CSG frame that's the Y axis.
      shifted[i] = (turned ? -positions[i + 1] : positions[i]) + dx
      shifted[i + 1] = (turned ? positions[i] : positions[i + 1]) - dz
      shifted[i + 2] = positions[i + 2] + lift
    }
    positionsList.push(shifted)
    normalsList.push(turned ? quarterTurn(normals) : normals)

    const reindexed = new Uint32Array(indices.length)
    for (let i = 0; i < indices.length; i++) {
      reindexed[i] = indices[i] + vertexOffset
    }
    indicesList.push(reindexed)

    // Each bin is its own solid, so its vertices are numbered after the previous bin's.
    const renumbered = new Uint32Array(solidVertices.length)
    let highest = -1
    for (let i = 0; i < solidVertices.length; i++) {
      renumbered[i] = solidVertices[i] + solidVertexOffset
      if (solidVertices[i] > highest) highest = solidVertices[i]
    }
    solidVerticesList.push(renumbered)
    solidVertexOffset += highest + 1

    vertexOffset += positions.length / 3
  }

  // Concat
  const totalPositions = positionsList.reduce((s, a) => s + a.length, 0)
  const totalIndices = indicesList.reduce((s, a) => s + a.length, 0)
  const positions = new Float32Array(totalPositions)
  const normals = new Float32Array(totalPositions)
  const indices = new Uint32Array(totalIndices)
  const solidVertices = new Uint32Array(totalPositions / 3)

  let pOff = 0
  let iOff = 0
  for (let i = 0; i < positionsList.length; i++) {
    positions.set(positionsList[i], pOff)
    normals.set(normalsList[i], pOff)
    solidVertices.set(solidVerticesList[i], pOff / 3)
    pOff += positionsList[i].length
    indices.set(indicesList[i], iOff)
    iOff += indicesList[i].length
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.setAttribute(SOLID_VERTEX, new THREE.BufferAttribute(solidVertices, 1))
  geo.setIndex(new THREE.BufferAttribute(indices, 1))
  return geo
}

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return blob.arrayBuffer()
}

/**
 * Build the STL ArrayBuffer for the current bake. Returns null if there's
 * nothing baked yet.
 */
export async function buildSTLArrayBuffer(
  bakeResults: Map<string, BakeResult>,
  placements?: Map<string, MeshPlacement>
): Promise<ArrayBuffer | null> {
  const geo = combineBakedMeshes(bakeResults, placements)
  if (!geo) return null
  const blob = exportSTLBlob(geo)
  return blobToArrayBuffer(blob)
}

/**
 * Build the 3MF ArrayBuffer for the current bake. Returns null if there's
 * nothing baked yet.
 *
 * With `objectNames`, each item is an object of its own in the file, called what they say.
 * Otherwise all of them are one object called `modelName`.
 */
export async function build3MFArrayBuffer(
  bakeResults: Map<string, BakeResult>,
  modelName: string,
  placements?: Map<string, MeshPlacement>,
  objectNames?: Map<string, string>
): Promise<ArrayBuffer | null> {
  const groups = objectNames
    ? [...bakeResults].map((entry) => new Map([entry]))
    : bakeResults.size > 0
      ? [bakeResults]
      : []
  if (groups.length === 0) return null
  const objects = groups.map((group) => ({
    name: objectNames?.get([...group.keys()][0]) ?? modelName,
    geometry: combineBakedMeshes(group, placements)!
  }))
  const blob = await export3MFBlob(objects)
  return blobToArrayBuffer(blob)
}

/**
 * Placements for the parts of one print plate, with the bed's front-left corner at 0, 0.
 * A plate's y goes toward the back, so it is the editor's turned around.
 */
export function placementsFromPlate(parts: readonly PlacedPart[]): Map<string, MeshPlacement> {
  return new Map(parts.map(({ id, x, y, turned }) => [id, { cx: x, cy: -y, turned }]))
}

/**
 * Placements for one file, as Preview shows them. A bin is raised onto its baseplates only when
 * they are in the file too: on its own it stands on the ground, ready to print.
 */
export function placementsFromItems(items: readonly ExportItem[]): Map<string, MeshPlacement> {
  const inFile = new Set(items.map((item) => item.id))
  return new Map(
    items.map((item) => {
      const { id, center } = item
      return [id, { cx: center.x, cy: center.y, lift: liftOf(item, inFile) }]
    })
  )
}
