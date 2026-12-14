/**
 * Cuts placed by hand: moving, adding and removing the grid lines a bin is split along, and
 * the pieces they give. Every cut is a whole number of grid units in from the bin's left
 * (`x`) or bottom (`y`) edge, strictly inside the bin, with no two on the same line.
 */
import type { SplitCuts } from './split-bin'

export type CutAxis = 'x' | 'y'

/** The bin's size in grid units, along each axis. */
export interface BinUnits {
  widthUnits: number
  depthUnits: number
}

/** A piece of the bin, in grid units from its lower-left corner. */
export interface CutPiece {
  x: number
  y: number
  widthUnits: number
  depthUnits: number
}

const unitsAlong = (bin: BinUnits, axis: CutAxis): number =>
  axis === 'x' ? bin.widthUnits : bin.depthUnits

/** Whether a bin can be cut at all: it is at least 2 grid units in one direction. */
export function canPlaceCuts(bin: BinUnits): boolean {
  return Math.max(bin.widthUnits, bin.depthUnits) >= 2
}

/**
 * Where placing cuts starts when there are no cuts that fit to start from (no print bed, or a
 * bin that fits it): one cut across the middle of the longer side, the width when they are
 * the same.
 */
export function startCuts(bin: BinUnits): SplitCuts {
  if (bin.widthUnits >= bin.depthUnits) {
    return { x: bin.widthUnits >= 2 ? [Math.floor(bin.widthUnits / 2)] : [], y: [] }
  }
  return { x: [], y: [Math.floor(bin.depthUnits / 2)] }
}

/** The cuts that are on a grid line inside the bin, sorted, each once. */
export function validCuts(cuts: SplitCuts, bin: BinUnits): SplitCuts {
  const keep = (list: number[], units: number): number[] =>
    [...new Set(list)]
      .filter((c) => Number.isInteger(c) && c > 0 && c < units)
      .sort((a, b) => a - b)
  return { x: keep(cuts.x, bin.widthUnits), y: keep(cuts.y, bin.depthUnits) }
}

/**
 * Cut `index` on `axis` moved to the grid line nearest `to`. It stops one unit in from the
 * bin's edges and from the cuts on either side, so cuts keep their order and never share a
 * line. The cuts come back unchanged when the cut stays where it is.
 */
export function moveCut(
  cuts: SplitCuts,
  bin: BinUnits,
  axis: CutAxis,
  index: number,
  to: number
): SplitCuts {
  const units = unitsAlong(bin, axis)
  const list = cuts[axis]
  if (index < 0 || index >= list.length || units < 2) return cuts
  const low = index > 0 ? list[index - 1] + 1 : 1
  const high = index < list.length - 1 ? list[index + 1] - 1 : units - 1
  const line = Math.min(high, Math.max(low, Math.round(to)))
  if (line === list[index]) return cuts
  return { ...cuts, [axis]: list.map((c, i) => (i === index ? line : c)) }
}

/**
 * A new cut on `axis`, in the middle of the widest piece along it, or null when every grid
 * line inside the bin already has a cut.
 */
export function addCut(cuts: SplitCuts, bin: BinUnits, axis: CutAxis): SplitCuts | null {
  const units = unitsAlong(bin, axis)
  const edges = [0, ...cuts[axis], units]
  let best: { from: number; to: number } | null = null
  for (let i = 0; i < edges.length - 1; i++) {
    const run = { from: edges[i], to: edges[i + 1] }
    if (run.to - run.from >= 2 && (!best || run.to - run.from > best.to - best.from)) best = run
  }
  if (!best) return null
  const line = best.from + Math.floor((best.to - best.from) / 2)
  return { ...cuts, [axis]: [...cuts[axis], line].sort((a, b) => a - b) }
}

/** The cuts without cut `index` on `axis`. */
export function removeCut(cuts: SplitCuts, axis: CutAxis, index: number): SplitCuts {
  return { ...cuts, [axis]: cuts[axis].filter((_, i) => i !== index) }
}

/** The pieces the cuts give, left to right and then bottom to top, as `splitBin` makes them. */
export function cutPieces(cuts: SplitCuts, bin: BinUnits): CutPiece[] {
  const valid = validCuts(cuts, bin)
  const xs = [0, ...valid.x, bin.widthUnits]
  const ys = [0, ...valid.y, bin.depthUnits]
  const pieces: CutPiece[] = []
  for (let j = 0; j < ys.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      pieces.push({
        x: xs[i],
        y: ys[j],
        widthUnits: xs[i + 1] - xs[i],
        depthUnits: ys[j + 1] - ys[j]
      })
    }
  }
  return pieces
}
