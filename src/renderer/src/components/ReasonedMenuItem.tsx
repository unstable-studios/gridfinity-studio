import { useId } from 'react'

/** What a menu item of either menu takes (`ContextMenuItem`, `MenubarItem`). */
interface MenuItemProps {
  disabled?: boolean
  onSelect?: (event: Event) => void
  className?: string
  children?: React.ReactNode
  'aria-disabled'?: true
  'aria-describedby'?: string
}

interface ReasonedMenuItemProps {
  as: React.ComponentType<MenuItemProps>
  label: string
  disabled: boolean
  /** Why it can't run and what to do, when it can't. */
  reason: string | null
  onSelect: () => void
  /** What comes after the label, such as the shortcut. */
  children?: React.ReactNode
}

/**
 * A command in a menu, with what to do when it can't run. Grayed out with a reason, it still takes
 * the focus, so the reason is read out, and choosing it does nothing and leaves the menu open:
 * https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#focusabilityofdisabledcontrols
 * Radix leaves an item out of the arrow keys once it is `disabled`, so then it only says it is.
 */
export default function ReasonedMenuItem({
  as: Item,
  label,
  disabled,
  reason,
  onSelect,
  children
}: ReasonedMenuItemProps): React.JSX.Element {
  const reasonId = useId()
  if (!disabled || !reason) {
    return (
      <Item disabled={disabled} onSelect={onSelect}>
        {label}
        {children}
      </Item>
    )
  }
  return (
    <Item
      aria-disabled
      aria-describedby={reasonId}
      className="text-zinc-500 focus:text-zinc-500 dark:text-zinc-400 dark:focus:text-zinc-400"
      onSelect={(event) => event.preventDefault()}
    >
      <span className="flex flex-col">
        <span>{label}</span>
        {/* Read as the description, not as part of the name. */}
        <span id={reasonId} aria-hidden className="text-[11px]">
          {reason}
        </span>
      </span>
      {children}
    </Item>
  )
}
