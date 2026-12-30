import { useMemo } from 'react'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import type { LayoutBaseplate } from '@/layout-engine/types'

/** Every baseplate on the canvas, read again on any change to it (tick). */
export function useBaseplates(): LayoutBaseplate[] {
  const engine = useLayoutEngine()
  const { tick } = useEngineState()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => engine?.getAllBaseplates() ?? [], [engine, tick])
}
