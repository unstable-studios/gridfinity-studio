import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Point, SavedProject, SavedShape } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('align pockets to each other and center one in its bin', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'arrange.gfstudio')
  const align = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true })
  const shape = (p: SavedProject, id: string): SavedShape =>
    p.layoutSnapshot.shapes.find((s) => s.id === id)!
  const left = (s: SavedShape): number => s.x - s.width! / 2
  const top = (s: SavedShape): number => s.y - s.height! / 2

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)

  // A bin is selected: nothing to align.
  await expect(page.getByRole('group', { name: 'Align' })).toHaveCount(0)

  // Calibrate world→screen from a rectangle drawn on empty canvas.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const loose = saved.layoutSnapshot.shapes[0]
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  const bin = saved.layoutSnapshot.groups[0]
  const inBin = (fx: number, fy: number): Point =>
    toScreen({ x: bin.x + bin.width * fx, y: bin.y - bin.height * (1 - fy) })

  // A loose shape on its own has nothing to align to.
  await expect(page.getByRole('group', { name: 'Align' })).toHaveCount(0)

  // Pocket A, in the upper left of the bin. Drawing leaves it selected.
  const aFrom = inBin(0.15, 0.2)
  const aTo = inBin(0.35, 0.3)
  await app.selectTool('Rectangle')
  await app.drag(aFrom, aTo)
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const aId = saved.layoutSnapshot.shapes.find((s) => s.id !== loose.id)!.id
  const aDrawn = shape(saved, aId)
  expect(aDrawn.groupId).toBe(bin.id)

  // One pocket in a bin: it can be centered, not pushed against an edge.
  await expect(page.getByRole('group', { name: 'Align' }).getByRole('button')).toHaveCount(2)
  await expect(align('Align left')).toHaveCount(0)
  await align('Center horizontally in bin').click()
  saved = await app.save(file)
  // A grouped shape's saved position is relative to the bin's center.
  expect(shape(saved, aId).x, 'centered horizontally').toBeCloseTo(0, 3)
  expect(shape(saved, aId).y, 'vertical position untouched').toBeCloseTo(aDrawn.y, 3)
  await align('Center vertically in bin').click()
  saved = await app.save(file)
  expect(shape(saved, aId).y, 'centered vertically').toBeCloseTo(0, 3)
  expect(shape(saved, aId).groupId).toBe(bin.id)

  // Each align is one undo step.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  expect(shape(saved, aId).x, 'undo keeps the horizontal centering').toBeCloseTo(0, 3)
  expect(shape(saved, aId).y, 'undo reverts the vertical centering').toBeCloseTo(aDrawn.y, 3)

  // Pocket B, lower right and a different size. Then select both.
  const bFrom = inBin(0.6, 0.65)
  const bTo = inBin(0.9, 0.85)
  await app.selectTool('Rectangle')
  await app.drag(bFrom, bTo)
  await app.expectShapeCount(3)
  // Where a pocket is on screen: its saved position is relative to the
  // bin's center.
  const screenOf = (s: SavedShape): Point =>
    toScreen({ x: bin.x + bin.width / 2 + s.x, y: bin.y - bin.height / 2 + s.y })
  const aAt = screenOf(shape(saved, aId))
  await page.keyboard.down('Shift')
  await page.mouse.click(aAt.x, aAt.y)
  await page.keyboard.up('Shift')
  await expect(page.getByRole('group', { name: 'Align' }).getByRole('button')).toHaveCount(6)

  saved = await app.save(file)
  const bId = saved.layoutSnapshot.shapes.find((s) => s.id !== loose.id && s.id !== aId)!.id
  const before = { a: shape(saved, aId), b: shape(saved, bId) }
  expect(top(before.a)).not.toBeCloseTo(top(before.b), 1)

  await align('Align top').click()
  saved = await app.save(file)
  expect(top(shape(saved, aId)), 'tops line up').toBeCloseTo(top(shape(saved, bId)), 3)
  expect(top(shape(saved, aId)), 'at the higher of the two').toBeCloseTo(
    Math.min(top(before.a), top(before.b)),
    3
  )
  expect(shape(saved, aId).x, 'align top leaves x alone').toBeCloseTo(before.a.x, 3)
  expect(shape(saved, bId).x).toBeCloseTo(before.b.x, 3)

  await align('Align left').click()
  saved = await app.save(file)
  expect(left(shape(saved, aId)), 'left edges line up').toBeCloseTo(left(shape(saved, bId)), 3)
  expect(left(shape(saved, aId))).toBeCloseTo(Math.min(left(before.a), left(before.b)), 3)
  expect(saved.layoutSnapshot.groups[0].childIds.sort()).toEqual([aId, bId].sort())

  // Undo takes back the last align only.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  expect(shape(saved, bId).x, 'undo reverts align left').toBeCloseTo(before.b.x, 3)
  expect(top(shape(saved, aId)), 'and keeps align top').toBeCloseTo(top(shape(saved, bId)), 3)

  // An align that moves both pockets is still one undo step. Undo cleared
  // the selection, so select both again.
  const start = { a: shape(saved, aId), b: shape(saved, bId) }
  const aNow = screenOf(start.a)
  const bNow = screenOf(start.b)
  await page.mouse.click(aNow.x, aNow.y)
  await page.keyboard.down('Shift')
  await page.mouse.click(bNow.x, bNow.y)
  await page.keyboard.up('Shift')
  await align('Align horizontal centers').click()
  saved = await app.save(file)
  expect(shape(saved, aId).x, 'horizontal centers line up').toBeCloseTo(shape(saved, bId).x, 3)
  expect(shape(saved, aId).x, 'pocket A moved').not.toBeCloseTo(start.a.x, 1)
  expect(shape(saved, bId).x, 'pocket B moved').not.toBeCloseTo(start.b.x, 1)
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  expect(shape(saved, aId).x, 'one undo puts pocket A back').toBeCloseTo(start.a.x, 3)
  expect(shape(saved, bId).x, 'and pocket B').toBeCloseTo(start.b.x, 3)
  expect(top(shape(saved, aId)), 'without undoing align top').toBeCloseTo(top(shape(saved, bId)), 3)

  expect(app.errors).toEqual([])
})

test('distribute three shapes with equal gaps', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'distribute.gfstudio')
  const distribute = page.getByRole('button', { name: 'Distribute horizontally', exact: true })
  const sorted = (p: SavedProject): SavedShape[] =>
    [...p.layoutSnapshot.shapes].sort((a, b) => a.x - b.x)
  const gaps = (shapes: SavedShape[]): number[] =>
    shapes.slice(1).map((s, i) => s.x - s.width! / 2 - (shapes[i].x + shapes[i].width! / 2))

  await page.getByRole('button', { name: 'New project' }).click()

  // Three rectangles of different widths, unevenly spaced, on empty canvas.
  for (const [from, to] of [
    [650, 690],
    [710, 770],
    [900, 930]
  ]) {
    await app.selectTool('Rectangle')
    await app.drag({ x: from, y: 200 }, { x: to, y: 240 })
  }
  await app.expectShapeCount(3)
  const before = sorted(await app.save(file))
  expect(gaps(before)[0]).not.toBeCloseTo(gaps(before)[1], 1)

  // Two selected: align is offered, distribute is not.
  await page.keyboard.down('Shift')
  await page.mouse.click(740, 220)
  await page.keyboard.up('Shift')
  await expect(page.getByRole('button', { name: 'Align left', exact: true })).toBeEnabled()
  await expect(distribute).toHaveCount(0)
  await expect(page.getByText('Select 3 or more to distribute.')).toBeVisible()

  await page.keyboard.down('Shift')
  await page.mouse.click(670, 220)
  await page.keyboard.up('Shift')
  await expect(page.getByText('Select 3 or more to distribute.')).toHaveCount(0)
  await distribute.click()

  const after = sorted(await app.save(file))
  expect(
    after.map((s) => s.id),
    'order is unchanged'
  ).toEqual(before.map((s) => s.id))
  expect(gaps(after)[0], 'gaps are equal').toBeCloseTo(gaps(after)[1], 3)
  expect(after[0].x, 'first shape stays').toBeCloseTo(before[0].x, 3)
  expect(after[2].x, 'last shape stays').toBeCloseTo(before[2].x, 3)
  expect(after[1].y, 'only x changes').toBeCloseTo(before[1].y, 3)

  // One undo step.
  await app.menu('Edit', /^Undo/)
  const undone = sorted(await app.save(file))
  expect(undone[1].x, 'undo puts the middle shape back').toBeCloseTo(before[1].x, 3)

  expect(app.errors).toEqual([])
})

/**
 * A 2×2 bin with a loose rectangle beside it to calibrate world→screen. The loose rectangle
 * is selected at the end, since it was drawn last.
 */
async function binOnCanvas(file: string): Promise<{
  bin: SavedProject['layoutSnapshot']['groups'][number]
  looseId: string
  inBin: (fx: number, fy: number) => Point
}> {
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  const saved = await app.save(file)
  const loose = saved.layoutSnapshot.shapes[0]
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  const bin = saved.layoutSnapshot.groups[0]
  // fx from the left, fy from the top, as fractions of the bin.
  const inBin = (fx: number, fy: number): Point =>
    toScreen({ x: bin.x + bin.width * fx, y: bin.y - bin.height * (1 - fy) })
  return { bin, looseId: loose.id, inBin }
}

test('center a pocket in its bin from the Arrange menu and the keyboard', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'center-keys.gfstudio')
  const { looseId, inBin } = await binOnCanvas(file)

  // Nothing to arrange: the menu lists the commands, none of them can be chosen.
  await page.getByRole('menuitem', { name: 'Arrange', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Align left' })).toBeDisabled()
  await page.keyboard.press('Escape')

  await app.selectTool('Rectangle')
  await app.drag(inBin(0.1, 0.15), inBin(0.3, 0.3))
  await app.expectShapeCount(2)
  let saved = await app.save(file)
  const pocket = saved.layoutSnapshot.shapes.find((s) => s.id !== looseId)!
  expect(pocket.x).not.toBeCloseTo(0, 1)
  expect(pocket.y).not.toBeCloseTo(0, 1)

  // The drawn pocket is selected. Its position is relative to the bin's center.
  await page.keyboard.press('ControlOrMeta+Shift+V')
  saved = await app.save(file)
  let now = saved.layoutSnapshot.shapes.find((s) => s.id === pocket.id)!
  expect(now.y, 'the shortcut centers it vertically').toBeCloseTo(0, 3)
  expect(now.x, 'and leaves x alone').toBeCloseTo(pocket.x, 3)

  await app.menu('Arrange', 'Center horizontally in bin')
  saved = await app.save(file)
  now = saved.layoutSnapshot.shapes.find((s) => s.id === pocket.id)!
  expect(now.x, 'the menu centers it horizontally').toBeCloseTo(0, 3)
  expect(now.groupId).toBe(saved.layoutSnapshot.groups[0].id)

  // An edge align is not offered for one pocket, from the menu or the keyboard.
  await page.getByRole('menuitem', { name: 'Arrange', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Align left' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes.find((s) => s.id === pocket.id)!.x).toBeCloseTo(0, 3)

  // Each is one undo step.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  now = saved.layoutSnapshot.shapes.find((s) => s.id === pocket.id)!
  expect(now.x, 'undo takes back the menu’s centering').toBeCloseTo(pocket.x, 3)
  expect(now.y, 'and keeps the shortcut’s').toBeCloseTo(0, 3)

  expect(app.errors).toEqual([])
})

test('distribute and center the pockets of a selected bin', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'bin-pockets.gfstudio')
  const { bin, looseId, inBin } = await binOnCanvas(file)
  const button = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true })

  // Three pockets of different sizes, unevenly placed.
  for (const [from, to] of [
    [inBin(0.05, 0.1), inBin(0.2, 0.25)],
    [inBin(0.35, 0.55), inBin(0.6, 0.75)],
    [inBin(0.75, 0.3), inBin(0.85, 0.4)]
  ]) {
    await app.selectTool('Rectangle')
    await app.drag(from, to)
  }
  await app.expectShapeCount(4)
  let saved = await app.save(file)
  const pocketsOf = (p: SavedProject): SavedShape[] =>
    p.layoutSnapshot.shapes.filter((s) => s.id !== looseId)
  const before = pocketsOf(saved)
  expect(before.every((s) => s.groupId === bin.id)).toBe(true)

  // Select the bin from its row in the sidebar.
  await app.selectTool('Select')
  const binRow = page.getByRole('button', { name: /^Bin 1/ })
  await binRow.click()
  await expect(button('Center pockets horizontally')).toBeVisible()
  await expect(button('Align left')).toHaveCount(0)

  // Edges and gaps along an axis, in bin-center coordinates.
  const gapsAlong = (shapes: SavedShape[], axis: 'x' | 'y'): number[] => {
    const size = (s: SavedShape): number => (axis === 'x' ? s.width! : s.height!)
    const sorted = [...shapes].sort((a, b) => a[axis] - b[axis])
    const half = (axis === 'x' ? bin.width : bin.height) / 2
    const edges = [
      -half,
      ...sorted.flatMap((s) => [s[axis] - size(s) / 2, s[axis] + size(s) / 2]),
      half
    ]
    const gaps: number[] = []
    for (let i = 0; i < edges.length; i += 2) gaps.push(edges[i + 1] - edges[i])
    return gaps
  }
  expect(gapsAlong(before, 'x')[0]).not.toBeCloseTo(gapsAlong(before, 'x')[1], 1)

  // Pockets keep clear of the wall: the tolerance the bin is made smaller by, then the stacking
  // lip (2.85 mm), which reaches further in than the wall and the default clearance (1.2 mm).
  const lip = saved.layoutSnapshot.groups.find((g) => g.id === bin.id)!.metadata?.hasLip
  expect(lip, 'a new bin has a stacking lip').toBe(true)
  const margin = saved.gridfinity!.tolerance + 2.85
  // Equal gaps between the pockets, and to the bin's sides beyond the margin.
  const expectSpaced = (gaps: number[], what: string): void => {
    const between = gaps.slice(1, -1)
    for (const gap of between) expect(gap, `${what} gaps are equal`).toBeCloseTo(between[0], 3)
    expect(gaps[0], `${what}: first side`).toBeCloseTo(between[0] + margin, 3)
    expect(gaps[gaps.length - 1], `${what}: last side`).toBeCloseTo(between[0] + margin, 3)
  }

  // From the sidebar.
  await button('Distribute pockets horizontally').click()
  saved = await app.save(file)
  let after = pocketsOf(saved)
  const xGaps = gapsAlong(after, 'x')
  expectSpaced(xGaps, 'horizontal')
  for (const s of after) {
    const was = before.find((b) => b.id === s.id)!
    expect(s.y, 'only x changes').toBeCloseTo(was.y, 3)
    expect(s.groupId, 'pockets stay in the bin').toBe(bin.id)
  }

  // From the keyboard: the same, top to bottom.
  await page.keyboard.press('ControlOrMeta+Shift+E')
  saved = await app.save(file)
  const spaced = pocketsOf(saved)
  expectSpaced(gapsAlong(spaced, 'y'), 'vertical')

  // One undo step takes back the vertical spacing only.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  after = pocketsOf(saved)
  for (const s of after) {
    const was = before.find((b) => b.id === s.id)!
    expect(s.y, 'undo puts y back').toBeCloseTo(was.y, 3)
  }
  gapsAlong(after, 'x').forEach((gap, i) => expect(gap, 'and keeps x').toBeCloseTo(xGaps[i], 3))

  // From the Arrange menu: the pockets move together to the middle, keeping their places.
  await binRow.click()
  await app.menu('Arrange', 'Center pockets vertically')
  saved = await app.save(file)
  const centered = pocketsOf(saved)
  const top = Math.min(...centered.map((s) => s.y - s.height! / 2))
  const bottom = Math.max(...centered.map((s) => s.y + s.height! / 2))
  expect((top + bottom) / 2, 'the pockets are centered as a block').toBeCloseTo(0, 3)
  const shift = centered[0].y - after.find((s) => s.id === centered[0].id)!.y
  expect(shift).not.toBeCloseTo(0, 1)
  for (const s of centered) {
    expect(s.y - after.find((a) => a.id === s.id)!.y, 'all moved the same').toBeCloseTo(shift, 3)
  }

  expect(app.errors).toEqual([])
})

test('arrange a bin’s pockets in rows, putting one with no room beside the bin', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'pocket-rows.gfstudio')
  const { bin, looseId, inBin } = await binOnCanvas(file)

  for (const [from, to] of [
    [inBin(0.1, 0.1), inBin(0.3, 0.25)],
    [inBin(0.4, 0.5), inBin(0.6, 0.7)],
    [inBin(0.7, 0.3), inBin(0.85, 0.4)]
  ]) {
    await app.selectTool('Rectangle')
    await app.drag(from, to)
  }
  await app.expectShapeCount(4)
  let saved = await app.save(file)
  const pocketsOf = (p: SavedProject): SavedShape[] =>
    p.layoutSnapshot.shapes.filter((s) => s.id !== looseId)
  const before = pocketsOf(saved)

  await app.selectTool('Select')
  const binRow = page.getByRole('button', { name: /^Bin 1/ })
  await binRow.click()
  const rotation = page.getByRole('checkbox', { name: 'Allow rotation' })
  await expect(rotation, 'rotation is off until asked for').not.toBeChecked()
  await page.getByRole('button', { name: 'Arrange in rows', exact: true }).click()
  saved = await app.save(file)
  const rows = pocketsOf(saved)

  // One row, in bin-center coordinates: the same middle, and equal gaps between the pockets
  // and to the margin the stacking lip needs (the tolerance, then 2.85 mm).
  const margin = saved.gridfinity!.tolerance + 2.85
  for (const s of rows) {
    expect(s.y, 'one row').toBeCloseTo(rows[0].y, 3)
    expect(s.groupId, 'pockets stay in the bin').toBe(bin.id)
  }
  const sorted = [...rows].sort((a, b) => a.x - b.x)
  const edges = [
    -bin.width / 2 + margin,
    ...sorted.flatMap((s) => [s.x - s.width! / 2, s.x + s.width! / 2]),
    bin.width / 2 - margin
  ]
  const gaps: number[] = []
  for (let i = 0; i < edges.length; i += 2) gaps.push(edges[i + 1] - edges[i])
  for (const gap of gaps) expect(gap, 'equal gaps').toBeCloseTo(gaps[0], 3)
  expect(Math.abs(rows[0].y), 'the row is in the middle').toBeLessThan(0.001)

  // One undo puts every pocket back.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  for (const s of pocketsOf(saved)) {
    const was = before.find((b) => b.id === s.id)!
    expect([s.x, s.y], 'undo puts it back').toEqual([was.x, was.y])
  }

  // A pocket nearly as large as the bin has no room once the others need theirs.
  await app.selectTool('Rectangle')
  await app.drag(inBin(0.03, 0.03), inBin(0.97, 0.97))
  await app.expectShapeCount(5)
  saved = await app.save(file)
  const big = pocketsOf(saved).find((s) => !before.some((b) => b.id === s.id))!
  await app.selectTool('Select')
  await binRow.click()
  await app.menu('Arrange', 'Arrange pockets in rows')
  const bigName = big.metadata?.name ?? 'A pocket'
  await expect(page.getByText(`${bigName} doesn’t fit in the rows`)).toBeVisible()
  await expect(
    page.getByText('Undo, then make the bin larger or the pockets smaller, and arrange again.')
  ).toBeVisible()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'History' }).locator('ol button').first()
  ).toHaveText('Arrange 4 pockets')
  await page.getByRole('button', { name: 'Close history' }).click()
  saved = await app.save(file)
  // It is taken out of the bin and put loose beside it, clear of the bin.
  const outside = saved.layoutSnapshot.shapes.find((s) => s.id === big.id)!
  expect(outside.groupId, 'out of the bin').toBeNull()
  expect(outside.width, 'the same size').toBe(big.width)
  expect(outside.x, 'right of the bin').toBeGreaterThan(bin.x + bin.width)
  expect(saved.layoutSnapshot.groups[0].childIds).not.toContain(big.id)

  // Undo, as the notice says to, puts it back in the bin where it was.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  const back = saved.layoutSnapshot.shapes.find((s) => s.id === big.id)!
  expect([back.groupId, back.x, back.y], 'back in the bin').toEqual([bin.id, big.x, big.y])
  expect(saved.layoutSnapshot.groups[0].childIds).toContain(big.id)

  expect(app.errors).toEqual([])
})
