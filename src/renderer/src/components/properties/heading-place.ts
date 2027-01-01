import { createContext } from 'react'

/**
 * Where the Properties panel draws its heading: the element above the fields, which stays in
 * place while they scroll (`PropertiesSidebar.tsx`). Null where there is none, as for the fields
 * of a kind that come second in the panel, and for a kind's component mounted on its own.
 * `HeadedFields` reads it.
 */
export const HeadingPlace = createContext<HTMLElement | null>(null)
