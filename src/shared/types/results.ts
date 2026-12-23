/**
 * Why an operation did not succeed, when it is not a plain failure.
 * - `cancelled`: the person dismissed the file dialog. Not an error.
 * - `invalid`: the project data failed validation, on open (the file is not a
 *   valid project) or on save (the project in memory is inconsistent).
 * - `too-new`: the project file was written by a later version of the app.
 * - `too-old`: the project file is from before the oldest format the app reads.
 * - `over-limits`: a sound project file whose patterns pass a limit:
 *   nested more than 4 deep, more than 10,000 copies in one pattern, or more than 50,000
 *   pockets in the layout.
 * - `too-large`: the file to import has more bytes than the app reads.
 */
export type FailureReason =
  'cancelled' | 'invalid' | 'too-new' | 'too-old' | 'over-limits' | 'too-large'

/** Result of an IPC file operation. `error` carries the underlying detail. */
export interface OperationResult<T = void> {
  success: boolean
  data?: T
  error?: string
  reason?: FailureReason
}
