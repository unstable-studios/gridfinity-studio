import { useContext } from 'react'
import { createPortal } from 'react-dom'
import { SECTION_TITLE_CLASS } from '@/components/SidebarSection'
import { HeadingPlace } from './heading-place'

/**
 * The first fields of a kind of selection, under the title that says what is selected: "Bin
 * properties", "3 bins selected". In the Properties panel that title is the panel's heading: it
 * is drawn in the panel's heading place, so it stays at the top when the fields are taller than
 * the window, and the fields scroll under it. With no such place it is the title over its
 * fields, drawn as any other part of a panel has one (`SidebarSection`).
 */
export function HeadedFields({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  const place = useContext(HeadingPlace)
  return (
    // The same two children either way, so the fields are not built again when the place comes.
    <div data-headed-fields="">
      {place ? (
        createPortal(<p className={SECTION_TITLE_CLASS}>{title}</p>, place)
      ) : (
        <p className={`${SECTION_TITLE_CLASS} mb-2`}>{title}</p>
      )}
      {children}
    </div>
  )
}
