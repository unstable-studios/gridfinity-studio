import { create } from 'zustand'
import type { DrawerAlign } from '@/lib/drawer'

/**
 * Where baseplates go in the drawer, as last chosen (spec 014). Fill drawer and Pad to drawer go
 * by it too. A way of working, not part of the project: it isn't saved.
 */
export const useDrawerAlign = create<DrawerAlign>(() => ({ across: 'center', deep: 'middle' }))
