import { useRef, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useLayoutEngine } from '@/layout-engine'
import { useJoinRequest } from '@/hooks/useJoinBins'
import { joinBins, planJoin } from '@/lib/join-bins'
import { notifyJoinBlocked } from '@/lib/project-notices'

/**
 * Which value to keep for each setting the bins being joined differ in. Opens when a join
 * needs it (`useJoinCommand`); nothing changes until **Join** is clicked. Mount this once.
 */
export default function JoinBinsDialog(): React.JSX.Element {
  const engine = useLayoutEngine()
  const { plan, onJoined } = useJoinRequest()
  // The plan on show, kept while the dialog closes so its content stays put.
  const [shown, setShown] = useState(plan)
  // The option picked for each setting, by key: an index into its options. The first bin's
  // value until another is picked.
  const [picked, setPicked] = useState<Record<string, number>>({})
  if (plan && plan !== shown) {
    setShown(plan)
    setPicked({})
  }
  // The joined bin, and what to do with it once the dialog has closed.
  const joined = useRef<{ id: string; onJoined?: (binId: string) => void } | null>(null)

  const close = (): void => useJoinRequest.setState({ plan: null, onJoined: undefined })
  const join = (): void => {
    if (!engine || !plan) return
    close()
    // The layout can change behind the dialog, by undo for one: plan again from what is there.
    const now = planJoin(engine, plan.binIds, engine.getGridConfig().size)
    if (now?.kind === 'blocked') notifyJoinBlocked(now.blocker)
    if (now?.kind !== 'join') return
    const values = Object.fromEntries(
      plan.choices.map((choice) => [choice.key, choice.options[picked[choice.key] ?? 0].value])
    )
    const id = joinBins(engine, now, values)
    joined.current = id ? { id, onJoined } : null
  }

  return (
    <Dialog open={plan !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent
        className="sm:max-w-sm"
        onCloseAutoFocus={(e) => {
          // A join started from a control it takes away puts the keyboard somewhere itself.
          const done = joined.current
          joined.current = null
          if (done?.onJoined) {
            e.preventDefault()
            done.onJoined(done.id)
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Join {shown?.binIds.length} bins</DialogTitle>
          <DialogDescription>
            The joined bin is as tall as the tallest. Choose what to keep where they differ.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {shown?.choices.map((choice) => (
            <fieldset key={choice.key} className="space-y-1">
              <legend className="mb-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {choice.label}
              </legend>
              {choice.options.map((option, i) => {
                // A name is its own bin's; other values say which bins have them.
                const own = choice.key === 'name' && option.bins.length === 1
                return (
                  <label key={i} className="flex items-start gap-2 text-sm">
                    <input
                      type="radio"
                      name={`join-${choice.key}`}
                      className="mt-1"
                      checked={(picked[choice.key] ?? 0) === i}
                      onChange={() => setPicked((p) => ({ ...p, [choice.key]: i }))}
                    />
                    <span>
                      {option.label}
                      {!own && (
                        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                          {option.bins.join(', ')}
                        </span>
                      )}
                    </span>
                  </label>
                )
              })}
            </fieldset>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button onClick={join}>Join</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
