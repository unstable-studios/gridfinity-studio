/**
 * A name for the undo step a command makes, when what changed doesn't say what was done:
 * pockets arranged in rows look like pockets moved. The history reads it while the change
 * is recorded, in place of the name `describeChange` would give.
 */
let current: string | null = null

/**
 * Run `fn`, which makes one change, with the step it records named `name`. The history
 * reads the name while the engine reports the change, so `fn` must make it synchronously and
 * not inside an outer `engine.batch`: an outer batch reports it after `fn` returns, under the
 * outer call's name, if it has one.
 */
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
