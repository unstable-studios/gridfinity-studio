import { create } from 'zustand'
import { STARTING_ALIGN } from '@/lib/drawer'
import type { DrawerAlign } from '@/lib/drawer'

/**
 * Where baseplates go in the drawer, as last chosen (spec 014). Fill space and Pad to space go
 * by it too. A way of working, not part of the project: it isn't saved.
 */
export const useDrawerAlign = create<DrawerAlign>(() => ({ ...STARTING_ALIGN }))
