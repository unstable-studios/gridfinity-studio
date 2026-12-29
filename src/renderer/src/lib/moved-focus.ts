/**
 * For `onCloseAutoFocus`, which Radix calls a moment after what closed has left the page, to give
 * the focus back to where it was opened from. By then the focus can be somewhere else, such as in
 * a menu that would close without it. Then it stays there.
 */
export function keepMovedFocus(e: Event): void {
  const { activeElement, body } = document
  // The body has it when what had it is gone. A dialog around it takes it from there, for itself
  // and not for anything in it, and that is no reason to leave it there.
  if (!activeElement || activeElement === body) return
  if (activeElement.matches('[data-slot="dialog-content"]')) return
  e.preventDefault()
}
