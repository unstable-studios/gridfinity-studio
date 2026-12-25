/**
 * A build that the geometry module could not get through, for lack of memory above all. A build
 * that the builders themselves call off, as when nothing is left of the bin, is a plain `Error`.
 */
export class BuildCrash extends Error {}

/** Whether something thrown while building is a crash, and not an error of the builders' own. */
export function isCrash(thrown: unknown): boolean {
  return (
    // The geometry module throws a number where it has no memory left for what it makes.
    !(thrown instanceof Error) ||
    thrown instanceof WebAssembly.RuntimeError ||
    // An array too large to make.
    thrown instanceof RangeError
  )
}
