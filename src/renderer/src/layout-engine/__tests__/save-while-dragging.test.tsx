/**
 * @vitest-environment jsdom
 *
 * A save asked for by closing the window comes with no key in it, and can come in the
 * middle of a drag: what is saved is the layout as it was before the drag.
 */
import 'vitest-canvas-mock'

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import Konva from 'konva'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useProject } from '@/hooks/useProject'
import { createEmptyProject } from '../../../../shared/types/project'
import { createLayoutEngine } from '../create-engine'
import { LayoutEngineCtx } from '../engine-context'
import { useProjectEngineSync } from '../useProjectEngineSync'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Sync(): null {
  useProjectEngineSync()
  return null
}

it('saves nothing half way when the window is closed in the middle of a drag', async () => {
  const save = vi.fn().mockResolvedValue({ success: true, data: '/projects/bins.gfstudio' })
  vi.stubGlobal('api', { project: { save } })
  const container = document.body.appendChild(document.createElement('div'))
  const engine = createLayoutEngine()
  engine.mount(container)
  const root = createRoot(document.createElement('div'))
  const ref = { current: null }
  await act(async () => {
    useProject.setState({
      project: createEmptyProject('Bins'),
      filePath: '/projects/bins.gfstudio'
    })
    root.render(
      <LayoutEngineCtx.Provider
        value={{ engine, containerRef: ref, sidebarRef: ref, gestureRef: ref }}
      >
        <Sync />
      </LayoutEngineCtx.Provider>
    )
  })
  await act(async () =>
    engine.addShape({
      id: 'pocket',
      type: 'rect',
      x: 200,
      y: 40,
      width: 10,
      height: 10,
      rotation: 0,
      fill: '#cccccc',
      stroke: '#000000',
      strokeWidth: 1,
      groupId: null
    })
  )

  const pocket = Konva.stages.at(-1)!.findOne((node: Konva.Node) => node.id() === 'pocket')!
  pocket.startDrag()
  pocket.x(20)
  await act(() => useProject.getState().saveProject())

  expect(save.mock.calls[0][0].layoutSnapshot.shapes).toMatchObject([{ id: 'pocket', x: 200 }])

  await act(async () => root.unmount())
  engine.dispose()
  container.remove()
  vi.unstubAllGlobals()
})
