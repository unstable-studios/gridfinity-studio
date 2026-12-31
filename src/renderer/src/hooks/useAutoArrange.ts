import { isBinGroup, useEngineContents, useLayoutEngine } from '@/layout-engine'
import { useAppMode } from './useAppMode'
import { showAppDialog } from './useAppDialogs'
import { useWorkingOnBaseplates } from './useBaseplateWork'

const open = (): void => showAppDialog('autoArrange')

/**
 * Auto-arrange bins…, as the Arrange menu and More on the tool rail offer it: whether there is
 * a bin to arrange, and opening its dialog.
 */
export function useAutoArrangeCommand(): { canArrange: boolean; open: () => void } {
  const engine = useLayoutEngine()
  const { mode } = useAppMode()
  const baseplates = useWorkingOnBaseplates()
  // Read again after every change to the canvas: a bin added or removed changes no selection.
  useEngineContents()
  // Bins can't be moved while baseplates are worked on.
  const canArrange =
    mode === 'layout' && !baseplates && engine !== null && engine.getAllGroups().some(isBinGroup)
  return { canArrange, open }
}
