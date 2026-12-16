/** "Pattern…" in a menu, with what to do when it can't run: a disabled item takes no hover. */
export default function PatternItemLabel({ reason }: { reason: string | null }): React.JSX.Element {
  return (
    <span className="flex flex-col">
      <span>Pattern…</span>
      {reason && <span className="text-[11px] text-zinc-500">{reason}</span>}
    </span>
  )
}
