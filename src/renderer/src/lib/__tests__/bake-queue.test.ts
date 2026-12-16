import { describe, it, expect } from 'vitest'
import { BakeEdits, BakeQueue } from '../bake-queue'

interface Pending {
  id: string
  resolve: (value: string) => void
  reject: (error: Error) => void
}

function setup(): { queue: BakeQueue<string>; bakes: Pending[]; log: string[]; gone: Set<string> } {
  const bakes: Pending[] = []
  const log: string[] = []
  const gone = new Set<string>()
  const queue = new BakeQueue<string>({
    bake: (id) => {
      if (gone.has(id)) return null
      return new Promise<string>((resolve, reject) => bakes.push({ id, resolve, reject }))
    },
    onStart: (id) => log.push(`start ${id}`),
    onDone: (id, result) => log.push(`done ${id} ${result}`),
    onError: (id, error) => log.push(`error ${id} ${(error as Error).message}`)
  })
  return { queue, bakes, log, gone }
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe('BakeQueue', () => {
  it('bakes once per request when nothing is running', async () => {
    const { queue, bakes, log } = setup()
    queue.request('a')
    bakes[0].resolve('v1')
    await settled()
    expect(log).toEqual(['start a', 'done a v1'])
    expect(bakes).toHaveLength(1)
  })

  it('runs one more bake after a success when requests arrived meanwhile', async () => {
    const { queue, bakes, log } = setup()
    queue.request('a')
    queue.request('a')
    queue.request('a')
    expect(bakes).toHaveLength(1)

    bakes[0].resolve('v1')
    await settled()
    expect(bakes).toHaveLength(2)

    bakes[1].resolve('v2')
    await settled()
    expect(log).toEqual(['start a', 'done a v1', 'start a', 'done a v2'])
    expect(bakes).toHaveLength(2)
  })

  it('runs one more bake after a failure when a request arrived meanwhile', async () => {
    const { queue, bakes, log } = setup()
    queue.request('a')
    queue.request('a')

    bakes[0].reject(new Error('bad geometry'))
    await settled()
    expect(bakes).toHaveLength(2)

    bakes[1].resolve('v2')
    await settled()
    expect(log).toEqual(['start a', 'error a bad geometry', 'start a', 'done a v2'])
  })

  it('does not bake again after a failure with nothing waiting', async () => {
    const { queue, bakes, log } = setup()
    queue.request('a')
    bakes[0].reject(new Error('bad geometry'))
    await settled()
    expect(log).toEqual(['start a', 'error a bad geometry'])
    expect(bakes).toHaveLength(1)
  })

  it('keeps ids independent', async () => {
    const { queue, bakes, log } = setup()
    queue.request('a')
    queue.request('b')
    expect(bakes.map((b) => b.id)).toEqual(['a', 'b'])
    bakes[1].resolve('b1')
    await settled()
    expect(log).toEqual(['start a', 'start b', 'done b b1'])
  })

  it('ignores the result of a bake for a forgotten id', async () => {
    const { queue, bakes, log } = setup()
    queue.request('a')
    queue.request('a')
    queue.forget('a')
    bakes[0].resolve('stale')
    await settled()
    expect(log).toEqual(['start a'])
    expect(bakes).toHaveLength(1)
  })

  it('bakes a forgotten id again when it comes back, ignoring the old bake', async () => {
    const { queue, bakes, log } = setup()
    queue.request('a')
    queue.forget('a')
    queue.request('a')
    expect(bakes).toHaveLength(2)

    bakes[1].resolve('fresh')
    bakes[0].resolve('stale')
    await settled()
    expect(log).toEqual(['start a', 'start a', 'done a fresh'])
  })

  it('skips an id with nothing to bake', async () => {
    const { queue, bakes, log, gone } = setup()
    gone.add('a')
    queue.request('a')
    await settled()
    expect(bakes).toHaveLength(0)
    expect(log).toEqual([])
  })

  it('reports a bake that cannot start as an error', async () => {
    const log: string[] = []
    const queue = new BakeQueue<string>({
      bake: () => {
        throw new Error('bad params')
      },
      onStart: (id) => log.push(`start ${id}`),
      onDone: (id) => log.push(`done ${id}`),
      onError: (id, error) => log.push(`error ${id} ${(error as Error).message}`)
    })
    queue.request('a')
    await settled()
    expect(log).toEqual(['error a bad params'])
  })

  it('still runs the waiting bake when the follow-up cannot start', async () => {
    const log: string[] = []
    const resolvers: Array<(value: string) => void> = []
    let calls = 0
    const queue = new BakeQueue<string>({
      bake: () => {
        calls++
        if (calls === 2) throw new Error('bad params')
        return new Promise<string>((resolve) => resolvers.push(resolve))
      },
      onStart: (id) => log.push(`start ${id}`),
      onDone: (id, result) => log.push(`done ${id} ${result}`),
      onError: (id, error) => log.push(`error ${id} ${(error as Error).message}`)
    })
    queue.request('a')
    queue.request('a')
    resolvers[0]('v1')
    await settled()
    expect(log).toEqual(['start a', 'done a v1', 'error a bad params'])

    // The id is free again: the next request bakes.
    queue.request('a')
    resolvers[1]('v3')
    await settled()
    expect(log).toEqual(['start a', 'done a v1', 'error a bad params', 'start a', 'done a v3'])
  })
})

describe('BakeEdits', () => {
  it('leaves a bake that started before an edit not ready, and the next one ready', async () => {
    const edits = new BakeEdits()
    const bakes: Array<(value: string) => void> = []
    const ready: string[] = []
    const queue = new BakeQueue<string>({
      bake: (id) => {
        edits.start(id)
        return new Promise<string>((resolve) => bakes.push(resolve))
      },
      onStart: () => {},
      onDone: (id, mesh) =>
        ready.push(`${id} ${mesh} ${edits.isCurrent(id) ? 'ready' : 'out of date'}`),
      onError: () => {}
    })

    queue.request('a')
    edits.edit()
    queue.request('a')
    bakes[0]('old')
    await settled()
    bakes[1]('new')
    await settled()

    expect(ready).toEqual(['a old out of date', 'a new ready'])
  })

  it('counts a bin as baked anew once forgotten', () => {
    const edits = new BakeEdits()
    edits.start('a')
    expect(edits.isCurrent('a')).toBe(true)
    edits.forget('a')
    expect(edits.isCurrent('a')).toBe(false)
  })
})
