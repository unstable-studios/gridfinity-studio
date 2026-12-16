/**
 * A name for the undo step a command makes, when what changed doesn't say what was done:
 * pockets arranged in rows look like pockets moved. The history reads it while the change
 * is recorded, in place of the name `describeChange` would give.
 */
let current: string | null = null

/** Run `fn`, which makes one change, with the step it records named `name`. */
export function withStepName(name: string, fn: () => void): void {
  const outer = current
  current = name
  try {
    fn()
  } finally {
    current = outer
  }
}

/** The name given to the step being recorded, or null for one named from what changed. */
export function stepName(): string | null {
  return current
}
