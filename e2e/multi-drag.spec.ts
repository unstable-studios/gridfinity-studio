import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Locator } from '@playwright/test'
import type { Point, SavedProject, WorldToScreen } from './app'

type Layout = SavedProject['layoutSnapshot']

let app: StudioApp
let start: Layout
let stepsAtStart: number
/** Three bins in a row, a cell apart, from the left, and a pocket near the corner of the first. */
let bins: Layout['groups']
let toScreen: WorldToScreen
let pocketAt: Point

const layout = async (): Promise<Layout> =>
  (await app.save(join(app.dir, 'multi-drag.gfstudio'))).layoutSnapshot

const steps = async (): Promise<number> => {
  const { page } = app
  const history = page.getByRole('button', { name: 'History', exact: true })
  await history.click()
  const count = await page.getByRole('region', { name: 'History' }).locator('ol button').count()
  await history.click()
  return count
}

/** A place in a bin clear of the pocket, to click and drag it by. */
const inBin = ({ x, y, width, height }: Layout['groups'][number]): Point =>
  toScreen({ x: x + width * 0.75, y: y - height * 0.25 })

/** Click the first of these, and the rest with Shift held. */
const select = async (points: Point[]): Promise<void> => {
  const { mouse, keyboard } = app.page
  const [first, ...rest] = points
  await mouse.click(first.x, first.y)
  await keyboard.down('Shift')
  for (const { x, y } of rest) await mouse.click(x, y)
  await keyboard.up('Shift')
}

const dragThrough = async ([first, ...rest]: Point[]): Promise<void> => {
  const { mouse } = app.page
  await mouse.move(first.x, first.y)
  await mouse.down()
  for (const { x, y } of rest) await mouse.move(x, y, { steps: 6 })
  await mouse.up()
}

/** The drop was one step, and undo and redo go between exactly these two layouts. */
const expectOneStep = async (dropped: Layout): Promise<void> => {
  expect(await steps()).toBe(stepsAtStart + 1)
  await app.menu('Edit', /^Undo/)
  expect(await layout()).toEqual(start)
  await app.menu('Edit', /^Redo/)
  expect(await layout()).toEqual(dropped)
}

test.beforeEach(async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  for (const count of [1, 2, 3]) {
    await page.getByRole('button', { name: '1×1', exact: true }).first().click()
    await app.expectBinCount(count)
  }
  // A rectangle drawn first, and undone, says where the canvas is.
  const [from, to] = [
    { x: 820, y: 180 },
    { x: 880, y: 230 }
  ]
  await app.selectTool('Rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  const drawn = await layout()
  toScreen = mappingFromDrawnRect(drawn.shapes[0], from, to)
  bins = [...drawn.groups].sort((a, b) => a.x - b.x)
  expect(bins.map(({ x }) => x - bins[0].x)).toEqual([0, 84, 168])
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(0)
  const corner = { x: bins[0].x + 12, y: bins[0].y - 12 }
  await app.selectTool('Rectangle')
  await app.drag(
    toScreen({ x: corner.x - 6, y: corner.y - 6 }),
    toScreen({ x: corner.x + 6, y: corner.y + 6 })
  )
  await app.expectShapeCount(1)
  pocketAt = toScreen(corner)
  start = await layout()
  expect(start.shapes[0].groupId).toBe(bins[0].id)
  stepsAtStart = await steps()
})

test.afterEach(async () => {
  await app.close()
})

test('a pocket of one of two selected bins moves alone', async () => {
  await select([inBin(bins[0]), inBin(bins[1])])
  await dragThrough([pocketAt, inBin(bins[1]), inBin(bins[2])])

  const dropped = await layout()
  expect(dropped.shapes[0].groupId).toBe(bins[2].id)
  const corners = (from: Layout): number[][] => from.groups.map(({ x, y }) => [x, y])
  expect(corners(dropped)).toEqual(corners(start))
  await expectOneStep(dropped)
})

test('a bin that is not selected stops at the ones that are', async () => {
  await select([inBin(bins[0]), inBin(bins[1])])
  // Around below the second bin, and up onto the first.
  const from = inBin(bins[2])
  const cell = toScreen({ x: 42, y: 0 }).x - toScreen({ x: 0, y: 0 }).x
  await dragThrough([
    from,
    { x: from.x, y: from.y + cell * 1.2 },
    { x: from.x - cell * 4, y: from.y + cell * 1.2 },
    { x: from.x - cell * 4, y: from.y + 4 }
  ])

  const dropped = await layout()
  const places = dropped.groups.map(({ id, x, y }) => ({ id, x, y }))
  const [first, second, third] = bins.map(({ id, x, y }) => ({ id, x, y }))
  expect(places).toEqual([first, second, { ...third, x: first.x, y: first.y + 42 }])
  await expectOneStep(dropped)
})

for (const by of ['pocket', 'bin'] as const) {
  test(`a pocket and its bin, dragged by the ${by}, move together`, async () => {
    await select([pocketAt, inBin(bins[0])])
    const from = by === 'pocket' ? pocketAt : inBin(bins[0])
    const cell = toScreen({ x: 42, y: 0 }).x - toScreen({ x: 0, y: 0 }).x
    await dragThrough([from, { x: from.x + cell, y: from.y + cell * 2 }])

    const dropped = await layout()
    const moved = dropped.groups.find(({ id }) => id === bins[0].id)!
    expect([moved.x - bins[0].x, moved.y - bins[0].y]).toEqual([42, 84])
    expect(dropped.shapes).toEqual(start.shapes)
    await expectOneStep(dropped)
  })
}

test('after Select all, a drag by a pocket moves everything', async () => {
  const { page } = app
  await app.menu('Edit', /^Select all/)
  const cell = toScreen({ x: 42, y: 0 }).x - toScreen({ x: 0, y: 0 }).x
  const down = [pocketAt, { x: pocketAt.x + cell, y: pocketAt.y + cell * 2 }]
  await dragThrough(down)

  const dropped = await layout()
  const shifted = bins.map(({ id, x, y }) => ({ id, x: x + 42, y: y + 84 }))
  const placesIn = (from: Layout): Array<{ id: string; x: number; y: number }> =>
    from.groups.map(({ id, x, y }) => ({ id, x, y })).sort((a, b) => a.x - b.x)
  expect(placesIn(dropped)).toEqual(shifted)
  expect(dropped.shapes, 'the pocket keeps its place in its bin').toEqual(start.shapes)
  await expectOneStep(dropped)

  // The last bin, taken out of the selection, stays. The rest still goes as one.
  const row = page.locator('aside button[aria-pressed]').filter({ hasText: /^Bin 3/ })
  const takeOut = {
    'on the canvas': async () => {
      await page.keyboard.down('Shift')
      await page.mouse.click(inBin(bins[2]).x, inBin(bins[2]).y)
      await page.keyboard.up('Shift')
    },
    'in the sidebar': () => row.click({ modifiers: ['ControlOrMeta'] })
  }
  for (const [where, take] of Object.entries(takeOut)) {
    // Undo leaves nothing selected, and from the keyboard it works the same.
    await app.menu('Edit', /^Undo/)
    await page.keyboard.press('ControlOrMeta+a')
    await take()
    await dragThrough(down)
    const without = await layout()
    const [first, second] = shifted
    expect(placesIn(without), where).toEqual(
      [first, second, { id: bins[2].id, x: bins[2].x, y: bins[2].y }].sort((a, b) => a.x - b.x)
    )
    expect(without.shapes, where).toEqual(start.shapes)
  }

  // Taken out and put back in the sidebar, it goes along again, and so does the pocket.
  await app.menu('Edit', /^Undo/)
  await page.keyboard.press('ControlOrMeta+a')
  await row.click({ modifiers: ['ControlOrMeta'] })
  await row.click({ modifiers: ['ControlOrMeta'] })
  await dragThrough(down)
  const putBack = await layout()
  expect(placesIn(putBack)).toEqual(shifted)
  expect(putBack.shapes).toEqual(start.shapes)
})

test('the only bin goes with its pocket after Select all, and stays when it was clicked', async () => {
  const { page } = app
  await select([inBin(bins[1]), inBin(bins[2])])
  await page.keyboard.press('Delete')
  await app.expectBinCount(1)
  start = await layout()
  stepsAtStart = await steps()
  const [bin] = start.groups
  const cell = toScreen({ x: 42, y: 0 }).x - toScreen({ x: 0, y: 0 }).x
  const far = { x: pocketAt.x + cell * 2, y: pocketAt.y + cell * 2 }

  await select([inBin(bin)])
  await dragThrough([pocketAt, far])
  const alone = await layout()
  expect(alone.groups[0]).toMatchObject({ x: bin.x, y: bin.y })
  expect(alone.shapes[0].groupId, 'the pocket is out of the bin').toBeNull()
  await expectOneStep(alone)
  await app.menu('Edit', /^Undo/)

  await app.menu('Edit', /^Select all/)
  await dragThrough([pocketAt, far])
  const together = await layout()
  expect(together.groups[0]).toMatchObject({ x: bin.x + 84, y: bin.y + 84 })
  expect(together.shapes).toEqual(start.shapes)
  await expectOneStep(together)
})

test('the pocket of a pattern goes with the bins it was selected with', async () => {
  const { page } = app
  await page.mouse.click(pocketAt.x, pocketAt.y)
  await app.menu('Edit', /^Pattern…/)
  const dialog = page.getByRole('dialog', { name: 'Pattern' })
  await dialog.getByRole('button', { name: /^Count X, / }).click()
  const count = dialog.getByRole('textbox', { name: 'Count X', exact: true })
  await count.fill('2')
  await count.press('Enter')
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  start = await layout()
  stepsAtStart = await steps()
  const [pattern] = (start as Layout & { patterns: Array<{ axes: Array<{ spacing: { value: number } }> }> }).patterns // prettier-ignore
  const pitch = pattern.axes[0].spacing.value
  const mm = toScreen({ x: 1, y: 0 }).x - toScreen({ x: 0, y: 0 }).x
  const copyAt = { x: pocketAt.x + pitch * mm, y: pocketAt.y }
  const row = (name: RegExp): Locator =>
    page.locator('aside button[aria-pressed]').filter({ hasText: name })

  const selectPocket = {
    'on the canvas': async () => {
      await page.mouse.dblclick(copyAt.x, copyAt.y)
      await expect(row(/^Rectangle/)).toHaveAttribute('aria-pressed', 'true')
    },
    'in the sidebar': () => row(/^Rectangle/).click()
  }
  for (const [where, selectIt] of Object.entries(selectPocket)) {
    for (const [by, from] of Object.entries({ pocket: pocketAt, copy: copyAt })) {
      for (const several of [1, 2]) {
        await selectIt()
        for (const [i, { x, y, width, height }] of bins.slice(0, several).entries()) {
          if (where === 'in the sidebar') {
            await row(new RegExp(`^Bin ${i + 1}`)).click({ modifiers: ['ControlOrMeta'] })
          } else {
            // Clear of the copies, which are along the edge nearest `y`.
            const clear = toScreen({ x: x + width * 0.5, y: y - height * 0.75 })
            await page.keyboard.down('Shift')
            await page.mouse.click(clear.x, clear.y)
            await page.keyboard.up('Shift')
          }
        }
        await dragThrough([from, { x: from.x, y: from.y + 84 * mm }])

        const dropped = await layout()
        const what = `${where}, by the ${by}, with ${several}`
        const down = dropped.groups.filter(({ id, y }) => y > bins.find((b) => b.id === id)!.y)
        expect(down, what).toHaveLength(several)
        expect(dropped.shapes, what).toEqual(start.shapes)
        await expectOneStep(dropped)
        await app.menu('Edit', /^Undo/)
      }
    }
  }
  expect(app.errors).toEqual([])
})
