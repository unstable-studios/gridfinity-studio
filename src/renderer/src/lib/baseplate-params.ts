/**
 * Turns a baseplate, as laid out in the editor, into the parameters of the solid (spec 014).
 */
import type { LayoutBaseplate } from '@/layout-engine/types'
import { baseThickness, featureModule } from '../../../shared/baseplate-features'
import type { FeatureHoles } from '../../../shared/baseplate-features'
import { BASEPLATE_PROFILE } from '../../../shared/gridfinity-dimensions'
import type { CSGBaseplateParams } from '../../../shared/types/worker'
import { baseplateName } from './baseplates'
import { MIN_LAND } from './fit-edges'

/** What the geometry worker needs to build a baseplate. `unit` is the size of a cell. */
export function buildBaseplateParams(plate: LayoutBaseplate, unit: number): CSGBaseplateParams {
  const { widthUnits, depthUnits, padding, features } = plate
  return { name: baseplateName(plate), widthUnits, depthUnits, baseUnit: unit, padding, features }
}

/** Sizes are compared this loosely, in mm. */
const NEAR = 1e-6

/** How wide a hole is at a height, or null above its top. */
function radiusAt({ profile }: FeatureHoles, z: number): number | null {
  const above = profile.findIndex(([height]) => height >= z)
  if (above < 0) return null
  const [top, wide] = profile[above]
  if (above === 0 || top === z) return wide
  const [bottom, from] = profile[above - 1]
  return from + ((wide - from) * (z - bottom)) / (top - bottom)
}

/**
 * Whether two sets of holes in a cell leave less than a printable wall between them. Holes
 * around the same middle are one hole: a magnet and the screw through the floor over it.
 */
function tooClose(a: FeatureHoles, b: FeatureHoles): boolean {
  const heights = [...a.profile, ...b.profile].map(([height]) => height)
  const reach = Math.max(
    ...heights.map((z) => {
      const [one, other] = [radiusAt(a, z), radiusAt(b, z)]
      return one === null || other === null ? 0 : one + other
    })
  )
  return a.at.some((from) =>
    b.at.some((to) => {
      const distance = Math.hypot(from.x - to.x, from.y - to.y)
      // To 0.01 mm, as sizes are shown.
      return distance > NEAR && Math.round((distance - reach) * 100) / 100 < MIN_LAND
    })
  )
}

/**
 * Warnings for holes that don't fit on the floor of a socket, or that run into each other or
 * nearly do. The plate is built with them as they are set.
 */
export function baseplateWarnings(plate: CSGBaseplateParams): string[] {
  const [opened] = BASEPLATE_PROFILE[BASEPLATE_PROFILE.length - 1]
  const room = plate.baseUnit / 2 - opened
  const base = baseThickness(plate.features)
  const features = plate.features.map((feature) => {
    const { label, cut } = featureModule(feature.type)
    const holes = cut(feature, plate.baseUnit, base)
    const radius = Math.max(...holes.profile.map(([, wide]) => wide))
    const inside = holes.at.every(
      ({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) + radius <= room + NEAR
    )
    return { label, holes, fits: inside && !tooClose(holes, holes) }
  })
  const fitting = features.filter(({ fits }) => fits)
  return [
    ...features
      .filter(({ fits }) => !fits)
      .map(({ label }) => `${label} don’t fit in a cell. Make them smaller.`),
    ...fitting.flatMap((one, i) =>
      fitting
        .slice(i + 1)
        .filter((other) => tooClose(one.holes, other.holes))
        .map(
          (other) =>
            `${one.label} and ${other.label.toLowerCase()} are too close together. Make them smaller.`
        )
    )
  ].map((text) => `${plate.name}: ${text}`)
}
