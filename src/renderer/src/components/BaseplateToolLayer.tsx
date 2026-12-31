/**
 * The Baseplate tool on the canvas (spec 014): a drag draws a baseplate, wherever it starts,
 * and the tool then goes back to Select, as the other drawing tools do. The tool only draws.
 * Selecting, moving and resizing baseplates are the Select tool's, done by the engine, and the
 * gesture recognizer keeps every press from them while this is mounted. Esc calls off what is
 * being drawn (`useBaseplateWorkRules`).
 *
 * Mounted on top of the engine canvas while the Baseplate tool is chosen. What is being drawn
 * is only shown here, never added to the engine, until the drag ends.
 */
import { useEffect, useState } from 'react'
import { useSelectToolForNewBaseplates } from '@/hooks/useBaseplateWork'
import { useEngineState, useLayoutEngineContext } from '@/layout-engine'
import { addBaseplate, baseplateFromDrag } from '@/lib/baseplates'
import type { DrawnBin } from '@/lib/draw-bin'
import type { Point } from '@/lib/draw-box'

const PREVIEW = { fill: 'rgba(20, 184, 166, 0.12)', stroke: '#14b8a6' }

export default function BaseplateToolLayer(): React.JSX.Element | null {
  const selectToolForNew = useSelectToolForNewBaseplates()
  const { engine, gestureRef } = useLayoutEngineContext()
  const { viewport } = useEngineState()
  const [drawn, setDrawn] = useState<DrawnBin | null>(null)

  useEffect(() => {
    const gestures = gestureRef.current
    if (!engine || !gestures) return
    const cells = (start: Point, current: Point): DrawnBin => {
      const { size, origin } = engine.getGridConfig()
      return baseplateFromDrag(start, current, size, origin)
    }
    gestures.setDrawHandler({
      move: (start, current) => setDrawn(cells(start, current)),
      end: (start, current) => {
        setDrawn(null)
        addBaseplate(engine, cells(start, current))
        selectToolForNew()
      },
      cancel: () => setDrawn(null)
    })
    return () => gestures.setDrawHandler(null)
  }, [engine, gestureRef, selectToolForNew])

  if (!drawn) return null
  const x = drawn.x * viewport.zoom - viewport.panX
  const y = (drawn.y - drawn.height) * viewport.zoom - viewport.panY
  const width = drawn.width * viewport.zoom
  const height = drawn.height * viewport.zoom
  return (
    <svg className="pointer-events-none absolute inset-0" width="100%" height="100%">
      <rect x={x} y={y} width={width} height={height} strokeWidth={1.5} {...PREVIEW} />
      <text
        x={x + width / 2}
        y={y + height / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={12}
        fontWeight={600}
        fill={PREVIEW.stroke}
      >
        {`${drawn.widthUnits}×${drawn.depthUnits}`}
      </text>
    </svg>
  )
}
