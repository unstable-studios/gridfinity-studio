import { useId } from 'react'
import { FieldNote } from '@/components/FieldNote'

/**
 * Fields for some of the selection. With a `note` they are shown disabled, and the note says
 * why: only some of the selected items have them.
 */
export function FieldGroup({
  title,
  note,
  children
}: {
  title?: string
  note?: string
  children: React.ReactNode
}): React.JSX.Element {
  const noteId = useId()
  return (
    <div className="space-y-2">
      {title && <p className="font-medium text-zinc-600 dark:text-zinc-300">{title}</p>}
      {note && <FieldNote id={noteId}>{note}</FieldNote>}
      <fieldset
        disabled={note !== undefined}
        aria-label={title}
        aria-describedby={note ? noteId : undefined}
        className="min-w-0 space-y-2 disabled:opacity-50"
      >
        {children}
      </fieldset>
    </div>
  )
}
