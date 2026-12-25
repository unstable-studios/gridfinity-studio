/**
 * Cuts outlines out of another one. Manifold does the work, behind a function, so that what reads
 * a drawing doesn't depend on it.
 */
import type { FillRule, PathPoint } from '../../../shared/svg-path'
import type { ManifoldModule } from './bin-csg-builder'

/** An outline as straight sides, and what of it is filled. */
export interface FilledOutline {
  corners: readonly PathPoint[][]
  fillRule: FillRule
}

/**
 * What is left of `from` without any of `cuts`: closed lines that neither cross nor overlap, those
 * around a hole the other way round. None when nothing is left.
 */
export type CutOut = (from: FilledOutline, cuts: readonly FilledOutline[]) => PathPoint[][]

export function cutOutWith(M: ManifoldModule): CutOut {
  const sectionOf = ({ corners, fillRule }: FilledOutline): InstanceType<typeof M.CrossSection> =>
    new M.CrossSection(
      corners.map((ring) => ring.map(({ x, y }) => [x, y])),
      fillRule === 'evenodd' ? 'EvenOdd' : 'NonZero'
    )
  return (from, cuts) => {
    const sections = [from, ...cuts].map(sectionOf)
    const left = M.CrossSection.difference(sections)
    const rings: Array<Array<[number, number]>> = left.toPolygons()
    for (const section of [...sections, left]) section.delete()
    return rings.map((ring) => ring.map(([x, y]) => ({ x, y })))
  }
}
