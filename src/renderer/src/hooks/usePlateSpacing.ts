/** The margin and gap of print plates, shared by the plates in Preview and the export. */
import { create } from 'zustand'
import { loadPlateSpacing, savePlateSpacing } from '@/lib/print-plates'
import type { PlateSpacing } from '@/lib/print-plates'

const usePlateSpacingStore = create<PlateSpacing>(() => loadPlateSpacing())

export function usePlateSpacing(): PlateSpacing {
  return usePlateSpacingStore()
}

/** Change the margin, the gap or both, and keep them on this computer. */
export function setPlateSpacing(change: Partial<PlateSpacing>): void {
  usePlateSpacingStore.setState(change)
  savePlateSpacing(usePlateSpacingStore.getState())
}
