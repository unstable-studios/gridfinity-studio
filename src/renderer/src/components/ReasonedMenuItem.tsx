import { useId } from 'react'

/** What a menu item of any menu takes (`ContextMenuItem`, `MenubarItem`, a dropdown's item). */
export interface MenuItemProps {
  disabled?: boolean
  onSelect?: (event: Event) => void
  className?: string
  children?: React.ReactNode
  'aria-disabled'?: true
  'aria-describedby'?: string
}

interface ReasonedMenuItemProps<Extra extends object> {
  as: React.ComponentType<MenuItemProps & Extra>
  /** What else that item takes, such as the value of a radio item. */
  itemProps?: Extra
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
 * The arrow keys skip an item that is `disabled` for Radix, so only one without a reason is.
 */
export default function ReasonedMenuItem<Extra extends object = object>({
  as: Item,
  itemProps,
  label,
  disabled,
  reason,
  onSelect,
  children
}: ReasonedMenuItemProps<Extra>): React.JSX.Element {
  const reasonId = useId()
  const extra = itemProps as Extra
  if (!disabled || !reason) {
    return (
      <Item {...extra} disabled={disabled} onSelect={onSelect}>
        {label}
        {children}
      </Item>
    )
  }
  return (
    <Item
      {...extra}
      aria-disabled
      aria-describedby={reasonId}
      className="text-zinc-500 focus:text-zinc-600 dark:text-zinc-400 dark:focus:text-zinc-400"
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
