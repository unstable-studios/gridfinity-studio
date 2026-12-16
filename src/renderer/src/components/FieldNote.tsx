/** Why the fields below it can't be used, and what to select instead. */
export function FieldNote({
  id,
  children
}: {
  id?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <p id={id} className="text-[10px] leading-tight text-zinc-500 dark:text-zinc-400">
      {children}
    </p>
  )
}
