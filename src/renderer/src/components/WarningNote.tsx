import { FieldNote } from './FieldNote'

/** How many pocket depth warnings are listed. Preview lists every one. */
const MAX_DEPTH_WARNINGS = 3

/** A warning under the field or in the section it is about. */
export function WarningNote({
  id,
  children
}: {
  id?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      id={id}
      className="flex items-start gap-1 text-[10px] leading-tight text-amber-700 dark:text-amber-400"
    >
      <span aria-hidden="true">⚠</span>
      <span>{children}</span>
    </div>
  )
}

/** The pockets cut too deep for their bins, with what leaves them too little room. */
export function DepthWarnings({
  id,
  warnings
}: {
  id?: string
  warnings: string[]
}): React.JSX.Element {
  return (
    <div id={id} className="space-y-1">
      {warnings.slice(0, MAX_DEPTH_WARNINGS).map((warning, index) => (
        <WarningNote key={index}>{warning}</WarningNote>
      ))}
      {warnings.length > MAX_DEPTH_WARNINGS && (
        <FieldNote>{warnings.length - MAX_DEPTH_WARNINGS} more in Preview.</FieldNote>
      )}
    </div>
  )
}
