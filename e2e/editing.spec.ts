import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, escapeRegExp, mappingFromDrawnRect } from './app'
import type { SavedProject, SavedShape } from './app'
import type { CommandId, MenuId } from '../src/shared/names'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('edit bins and pockets', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'edit.gfstudio')
  const shapeById = (p: SavedProject, id: string): SavedShape =>
    p.layoutSnapshot.shapes.find((s) => s.id === id)!

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)

  // The new bin is selected: its W, D and H fields sit side by side inside
  // its properties, each clear of the next field's label.
  const sizeFields = await app.properties.evaluate((sidebar) => {
    const fields = [...sidebar.querySelectorAll('button')]
      .filter((b) => /^\d+u$/.test(b.textContent ?? ''))
      .map((field) => {
        const label = field.parentElement!.previousElementSibling!
        return {
          left: label.getBoundingClientRect().left,
          right: field.getBoundingClientRect().right
        }
      })
    return { fields, overflows: sidebar.scrollWidth > sidebar.clientWidth }
  })
  expect(sizeFields.fields, 'W, D and H fields').toHaveLength(3)
  expect(sizeFields.overflows, 'properties do not scroll sideways').toBe(false)
  for (let i = 1; i < sizeFields.fields.length; i++) {
    expect(sizeFields.fields[i].left, 'size fields do not overlap').toBeGreaterThanOrEqual(
      sizeFields.fields[i - 1].right
    )
  }

  // Calibrate world→screen from a rectangle drawn on empty canvas.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  let saved = await app.save(file)
  const loose = saved.layoutSnapshot.shapes[0]
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  let bin = saved.layoutSnapshot.groups[0]

  // Pocket inside the bin. Saved coordinates of a grouped shape are relative
  // to its bin, so track the pocket's screen position from the drag itself.
  const pocketFrom = toScreen({ x: bin.x + bin.width * 0.3, y: bin.y - bin.height * 0.7 })
  const pocketTo = toScreen({ x: bin.x + bin.width * 0.6, y: bin.y - bin.height * 0.4 })
  const pocketAt = { x: (pocketFrom.x + pocketTo.x) / 2, y: (pocketFrom.y + pocketTo.y) / 2 }
  await app.selectTool('rectangle')
  await app.drag(pocketFrom, pocketTo)
  saved = await app.save(file)
  const pocketId = saved.layoutSnapshot.shapes.find((s) => s.id !== loose.id)!.id
  let pocket = shapeById(saved, pocketId)
  expect.soft(pocket.groupId, 'pocket drawn in bin belongs to bin').toBe(bin.id)
  const pocketInBin = pocket

  // Hover shows the tooltip with the pocket depth.
  await page.mouse.move(pocketAt.x + 2, pocketAt.y + 2)
  await page.mouse.move(pocketAt.x, pocketAt.y)
  await expect.soft(page.getByText(/^Depth: (Auto|[\d.]+)/), 'hover tooltip').toBeVisible()

  // Click selects it.
  await page.mouse.click(pocketAt.x, pocketAt.y)
  await expect.soft(app.sectionTitle('shapeProperties'), 'click selects pocket').toBeVisible()

  // Turning Auto off gives the pocket an explicit depth.
  expect.soft(pocket.metadata?.pocket?.depth ?? null, 'depth starts on Auto').toBeNull()
  await page.getByRole('switch', { name: 'Auto' }).click()
  saved = await app.save(file)
  expect
    .soft(typeof shapeById(saved, pocketId).metadata?.pocket?.depth, 'explicit depth is saved')
    .toBe('number')

  // A depth change is an edit like any other: it marks the project unsaved
  // and can be undone and redone. First a typed depth.
  const fullDepth = shapeById(saved, pocketId).metadata!.pocket!.depth as number
  // The depth field, named with its unit: the button shows the value, the box takes typing.
  const properties = app.properties
  const depthButton = properties.getByRole('button', { name: /^Depth, [\d.]+mm$/ })
  const depthInput = properties.getByRole('textbox', { name: 'Depth', exact: true })
  await depthButton.click()
  await depthInput.fill('5')
  await depthInput.press('Enter')
  await expect
    .soft(page.getByText('Unsaved', { exact: true }), 'typed depth is unsaved')
    .toBeVisible()
  saved = await app.save(file)
  expect.soft(shapeById(saved, pocketId).metadata?.pocket?.depth, 'typed depth is saved').toBe(5)
  await app.menu('undo')
  saved = await app.save(file)
  expect
    .soft(shapeById(saved, pocketId).metadata?.pocket?.depth, 'undo restores the depth before')
    .toBe(fullDepth)

  // Then the Auto switch. Undo cleared the selection, so select again.
  await page.mouse.click(pocketAt.x, pocketAt.y)
  await page.getByRole('switch', { name: 'Auto' }).click()
  await expect
    .soft(page.getByText('Unsaved', { exact: true }), 'depth change is unsaved')
    .toBeVisible()
  saved = await app.save(file)
  expect.soft(shapeById(saved, pocketId).metadata?.pocket?.depth ?? null, 'back on Auto').toBeNull()
  await app.menu('undo')
  saved = await app.save(file)
  expect
    .soft(typeof shapeById(saved, pocketId).metadata?.pocket?.depth, 'undo restores the depth')
    .toBe('number')
  await app.menu('redo')
  saved = await app.save(file)
  expect.soft(shapeById(saved, pocketId).metadata?.pocket?.depth ?? null, 'redo: Auto').toBeNull()
  await app.menu('undo')

  // Drag the pocket out of the bin, then back in.
  const outside = toScreen({ x: bin.x + bin.width + 60, y: bin.y - bin.height - 60 })
  await app.drag(pocketAt, outside)
  saved = await app.save(file)
  pocket = shapeById(saved, pocketId)
  expect.soft(pocket.groupId, 'dragged out: unassigned').toBeNull()
  expect
    .soft(saved.layoutSnapshot.groups[0].childIds, 'dragged out: bin has no children')
    .toEqual([])

  // The drag is one undo step: undo puts the pocket back in the bin where it
  // was, and redo takes it out again.
  await app.menu('undo')
  saved = await app.save(file)
  pocket = shapeById(saved, pocketId)
  expect.soft(pocket.groupId, 'undo drag out: back in the bin').toBe(bin.id)
  expect.soft(pocket.x, 'undo drag out: original x').toBeCloseTo(pocketInBin.x, 0)
  expect.soft(pocket.y, 'undo drag out: original y').toBeCloseTo(pocketInBin.y, 0)
  expect
    .soft(saved.layoutSnapshot.groups[0].childIds, 'undo drag out: bin lists the pocket')
    .toEqual([pocketId])
  await app.menu('redo')
  saved = await app.save(file)
  expect.soft(shapeById(saved, pocketId).groupId, 'redo drag out: unassigned').toBeNull()

  await app.drag(outside, pocketAt)
  saved = await app.save(file)
  pocket = shapeById(saved, pocketId)
  expect.soft(pocket.groupId, 'dragged back in: assigned').toBe(bin.id)
  expect.soft(pocket.x, 'back at its original place in the bin').toBeCloseTo(pocketInBin.x, 0)

  // Move the bin one grid unit right; it snaps and its pocket follows.
  const grip = toScreen({ x: bin.x + bin.width * 0.1, y: bin.y - bin.height * 0.1 })
  const unitPx = toScreen({ x: 42, y: 0 }).x - toScreen({ x: 0, y: 0 }).x
  await app.drag(grip, { x: grip.x + unitPx, y: grip.y })
  saved = await app.save(file)
  const moved = saved.layoutSnapshot.groups[0]
  expect.soft(moved.x - bin.x, 'bin moved one 42 mm unit').toBeCloseTo(42, 3)
  expect.soft(moved.y, 'bin stayed on its row').toBeCloseTo(bin.y, 3)
  const afterMove = shapeById(saved, pocketId)
  expect.soft(afterMove.groupId, 'pocket still in bin').toBe(bin.id)
  expect.soft(afterMove.x, 'pocket keeps its place in the bin').toBeCloseTo(pocket.x, 3)
  await page.mouse.move(pocketAt.x + unitPx + 2, pocketAt.y + 2)
  await page.mouse.move(pocketAt.x + unitPx, pocketAt.y)
  await expect
    .soft(page.getByText(/^Depth: (Auto|[\d.]+)/), 'pocket is drawn at moved bin')
    .toBeVisible()
  bin = moved

  // Resize the selected bin from its properties.
  await app.row('Bin 1').click()
  await app.pickSize(3, 2)
  saved = await app.save(file)
  expect
    .soft(saved.layoutSnapshot.groups[0].width, 'bin resized to 3 units wide')
    .toBeCloseTo(126, 3)
  expect
    .soft(saved.layoutSnapshot.groups[0].x, 'resize keeps lower-left corner')
    .toBeCloseTo(bin.x, 3)
  expect.soft(shapeById(saved, pocketId).groupId, 'pocket survives resize').toBe(bin.id)

  // Circle and polygon tools, clear of the properties of what is selected, at the right.
  await app.selectTool('circle')
  await app.drag({ x: 950, y: 180 }, { x: 990, y: 220 })
  await app.selectTool('polygon')
  for (const p of [
    { x: 880, y: 300 },
    { x: 940, y: 300 },
    { x: 910, y: 360 },
    { x: 880, y: 300 }
  ]) {
    await page.mouse.click(p.x, p.y)
  }
  saved = await app.save(file)
  expect
    .soft(saved.layoutSnapshot.shapes.map((s) => s.type).sort(), 'all shape tools')
    .toEqual(['circle', 'polygon', 'rect', 'rect'])

  // Delete the loose rectangle with the keyboard.
  await app.selectTool('select')
  await app.row('Rectangle 1').click()
  await page.keyboard.press('Delete')
  saved = await app.save(file)
  expect
    .soft(
      saved.layoutSnapshot.shapes.some((s) => s.id === loose.id),
      'Delete removes shape'
    )
    .toBe(false)

  // A second bin never lands on top of the first.
  await app.addBin(1, 1)
  saved = await app.save(file)
  expect.soft(saved.layoutSnapshot.groups, 'second bin added').toHaveLength(2)
  const [a, b] = saved.layoutSnapshot.groups
  const overlap =
    a &&
    b &&
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y - a.height < b.y &&
    b.y - b.height < a.y
  expect.soft(overlap, 'bins do not overlap').toBe(false)

  expect
    .soft(
      saved.layoutSnapshot.shapes.filter((s) => s.id.startsWith('preview-')),
      'no preview shapes'
    )
    .toEqual([])
  expect.soft(app.errors, 'no renderer errors').toEqual([])
})

test('changing a position in the sidebar is one undo step', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'position.gfstudio')
  // The value button next to the X label; clicking it turns it into an input.
  const xField = app.propertyField('X')

  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('rectangle')
  await app.drag({ x: 700, y: 300 }, { x: 780, y: 360 })
  await app.expectShapeCount(1)
  const drawn = (await app.save(file)).layoutSnapshot.shapes[0]

  // Drawing leaves the shape selected, so its properties are showing.
  const target = Math.round(drawn.x) + 10
  await xField.getByRole('button').click()
  await xField.locator('input').fill(String(target))
  await xField.locator('input').press('Enter')
  await expect(xField.getByRole('button')).toHaveText(target.toFixed(1))
  let saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].x, 'moved to the typed X').toBeCloseTo(target, 3)
  expect(saved.layoutSnapshot.shapes[0].y, 'Y untouched').toBeCloseTo(drawn.y, 3)

  await app.menu('undo')
  await app.expectShapeCount(1)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].x, 'undo restores X').toBeCloseTo(drawn.x, 3)

  await app.menu('redo')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].x, 'redo applies the typed X').toBeCloseTo(target, 3)

  // Undo and redo clear the selection. Select the shape again, then nudge X
  // with the scroll wheel: several steps, one undo step.
  await app.row('Rectangle 1').click()
  await expect(xField.getByRole('button')).toHaveText(target.toFixed(1))
  await xField.getByRole('button').hover()
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -100)
    await expect(xField.getByRole('button')).not.toHaveText((target + i).toFixed(1))
  }
  // The burst counts as finished once the wheel has been still for a moment.
  await page.waitForTimeout(800)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].x, 'wheel moved the shape').toBeCloseTo(target + 3, 3)
  await app.menu('undo')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].x, 'one undo takes back the whole burst').toBeCloseTo(
    target,
    3
  )

  expect(app.errors).toEqual([])
})

test('a pocket is sized and rounded in the sidebar, one undo step each', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'size.gfstudio')
  const field = (label: string): ReturnType<typeof page.locator> => app.propertyField(label)
  const type = async (label: string, value: number): Promise<void> => {
    await field(label).getByRole('button').click()
    await field(label).locator('input').fill(String(value))
    await field(label).locator('input').press('Enter')
  }
  const history = app.historySteps

  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('rectangle')
  await app.drag({ x: 700, y: 300 }, { x: 780, y: 360 })
  await app.expectShapeCount(1)
  const drawn = (await app.save(file)).layoutSnapshot.shapes[0]
  const shownX = await field('X').getByRole('button').textContent()
  const shownY = await field('Y').getByRole('button').textContent()

  // Drawing leaves the shape selected. Its size is the one drawn, with square corners.
  await expect(field('W').getByRole('button')).toHaveText(`${drawn.width!.toFixed(1)}mm`)
  await expect(field('H').getByRole('button')).toHaveText(`${drawn.height!.toFixed(1)}mm`)
  await expect(field('R').getByRole('button')).toHaveText('0.0mm')
  // Each field is named with its value, as the letter alone does not say what it is.
  await expect(
    page.getByRole('button', { name: `Width, ${drawn.width!.toFixed(1)}mm`, exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Corner radius, 0.0mm', exact: true })
  ).toBeVisible()

  // A typed width resizes it about its center: X and Y read as before.
  const width = Math.round(drawn.width!) + 10
  await type('W', width)
  await expect(field('W').getByRole('button')).toHaveText(`${width.toFixed(1)}mm`)
  await expect(field('X').getByRole('button')).toHaveText(shownX!)
  await expect(field('Y').getByRole('button')).toHaveText(shownY!)
  let saved = await app.save(file)
  let shape = saved.layoutSnapshot.shapes[0]
  expect(shape.width, 'the typed width').toBeCloseTo(width, 3)
  expect(shape.height, 'height untouched').toBeCloseTo(drawn.height!, 3)
  expect(shape.x, 'center kept').toBeCloseTo(drawn.x, 3)
  expect(shape.y, 'center kept').toBeCloseTo(drawn.y, 3)

  // A corner radius past half the shorter side stops there.
  await type('R', 1000)
  const half = Math.min(width, drawn.height!) / 2
  await expect(field('R').getByRole('button')).toHaveText(`${half.toFixed(1)}mm`)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].cornerRadius, 'radius clamped').toBeCloseTo(half, 3)

  // Each edit is one step, named in History.
  await app.historyButton.click()
  await expect(history).toHaveText([
    'Change Rectangle 1',
    'Resize Rectangle 1',
    'Add Rectangle 1',
    'Start'
  ])
  await app.menu('undo')
  saved = await app.save(file)
  shape = saved.layoutSnapshot.shapes[0]
  expect(shape.cornerRadius ?? 0, 'undo takes back the radius').toBe(0)
  expect(shape.width, 'and only the radius').toBeCloseTo(width, 3)
  await app.menu('undo')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].width, 'undo takes back the width').toBeCloseTo(
    drawn.width!,
    3
  )

  // An ellipse with equal sides is a circle, sized by its diameter.
  await app.selectTool('circle')
  await app.drag({ x: 900, y: 300 }, { x: 960, y: 360 })
  await app.expectShapeCount(2)
  await expect(field('Ø')).toHaveCount(1)
  await type('Ø', 30)
  saved = await app.save(file)
  const circle = saved.layoutSnapshot.shapes.find((s) => s.type === 'circle')!
  expect(circle.radiusX, 'the typed diameter').toBeCloseTo(15, 3)
  expect(circle.radiusY).toBeCloseTo(15, 3)

  // An ellipse typed to equal sides stays an ellipse in the sidebar while it is selected.
  await app.selectTool('circle')
  await app.drag({ x: 900, y: 440 }, { x: 980, y: 480 })
  await app.expectShapeCount(3)
  await expect(field('W')).toHaveCount(1)
  await type('W', 20)
  await type('H', 20)
  await expect(field('W')).toHaveCount(1)
  await expect(field('H')).toHaveCount(1)
  await expect(field('Ø')).toHaveCount(0)
  await type('W', 30)
  saved = await app.save(file)
  const oval = saved.layoutSnapshot.shapes.find((s) => s.type === 'circle' && s.id !== circle.id)!
  expect(oval.radiusX, 'it can still be made an ellipse again').toBeCloseTo(15, 3)
  expect(oval.radiusY).toBeCloseTo(10, 3)

  expect(app.errors).toEqual([])
})

test('a pocket position reads on the canvas or in its bin', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'frame.gfstudio')
  const xValue = app.propertyField('X')
  const yValue = app.propertyField('Y')
  const frame = (name: 'Canvas' | 'Bin'): ReturnType<typeof page.getByRole> =>
    page.getByRole('radiogroup', { name: 'Relative to' }).getByRole('radio', { name, exact: true })

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)

  // Calibrate world→screen from a rectangle drawn on empty canvas. A shape
  // outside every bin is on the canvas already, so there is nothing to pick.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  await expect(frame('Bin')).toHaveCount(0)
  let saved = await app.save(file)
  const loose = saved.layoutSnapshot.shapes[0]
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  const bin = saved.layoutSnapshot.groups[0]
  // The file stores Y increasing downward, and a pocket relative to its
  // bin's center. The sidebar shows the origin at the lower left with Y
  // increasing upward: the canvas origin, or the bin's lower-left corner.
  const binCenterX = bin.x + bin.width / 2
  const binCenterY = bin.y - bin.height / 2
  const fixed = (n: number): string => n.toFixed(1).replace(/^-(0\.0)$/, '$1')

  // A pocket in the bin, left of center. Drawing leaves it selected.
  await app.selectTool('rectangle')
  await app.drag(
    toScreen({ x: bin.x + bin.width * 0.2, y: bin.y - bin.height * 0.7 }),
    toScreen({ x: bin.x + bin.width * 0.4, y: bin.y - bin.height * 0.5 })
  )
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const pocketId = saved.layoutSnapshot.shapes.find((s) => s.id !== loose.id)!.id
  const pocket = (p: SavedProject): SavedShape =>
    p.layoutSnapshot.shapes.find((s) => s.id === pocketId)!
  const storedX = pocket(saved).x
  const storedY = pocket(saved).y
  expect(pocket(saved).groupId).toBe(bin.id)
  // Drawn left of and above the bin's center.
  expect(storedX).toBeLessThan(0)
  expect(storedY).toBeLessThan(0)

  // Canvas is the default: X and Y are where the pocket is on the canvas,
  // with Y increasing upward.
  await expect(frame('Canvas')).toBeChecked()
  await expect(xValue.getByRole('button')).toHaveText(fixed(binCenterX + storedX))
  await expect(yValue.getByRole('button')).toHaveText(fixed(-binCenterY - storedY))

  // Bin measures from the bin's lower-left corner. A pocket left of and
  // above center is less than half-way across and more than half-way up.
  await frame('Bin').click()
  await expect(xValue.getByRole('button')).toHaveText(fixed(storedX + bin.width / 2))
  await expect(yValue.getByRole('button')).toHaveText(fixed(bin.height / 2 - storedY))
  expect(storedX + bin.width / 2).toBeLessThan(bin.width / 2)
  expect(bin.height / 2 - storedY).toBeGreaterThan(bin.height / 2)

  // Typing a larger Y moves the pocket up, which is a smaller stored Y.
  const higher = Math.round(bin.height / 2 - storedY) + 4
  await yValue.getByRole('button').click()
  await yValue.locator('input').fill(String(higher))
  await yValue.locator('input').press('Enter')
  await expect(yValue.getByRole('button')).toHaveText(fixed(higher))
  saved = await app.save(file)
  expect(pocket(saved).y, 'moved up').toBeCloseTo(bin.height / 2 - higher, 3)
  expect(pocket(saved).y).toBeLessThan(storedY)
  await app.menu('undo')
  await app.row('Rectangle 2').click()

  // Relative to the bin, a value past the edge stops at the edge, so the
  // pocket stays in the bin and the number shown is where it is.
  await xValue.getByRole('button').click()
  await xValue.locator('input').fill('1000')
  await xValue.locator('input').press('Enter')
  await expect(xValue.getByRole('button')).toHaveText(fixed(bin.width))
  saved = await app.save(file)
  expect(pocket(saved).groupId, 'still in the bin').toBe(bin.id)
  expect(pocket(saved).x, 'at the right edge').toBeCloseTo(bin.width / 2, 3)
  await app.menu('undo')
  saved = await app.save(file)
  expect(pocket(saved).x, 'undo puts it back').toBeCloseTo(storedX, 3)
  expect(pocket(saved).y).toBeCloseTo(storedY, 3)

  // The choice of frame is kept. Undo cleared the selection, so select the
  // pocket again, then go back to the canvas.
  await app.row('Rectangle 2').click()
  await expect(frame('Bin')).toBeChecked()
  await frame('Canvas').click()

  // A value typed on the canvas reads back as typed, and moves the pocket by
  // the difference.
  const typed = Math.round(binCenterX + storedX) + 6
  await xValue.getByRole('button').click()
  await xValue.locator('input').fill(String(typed))
  await xValue.locator('input').press('Enter')
  await expect(xValue.getByRole('button')).toHaveText(fixed(typed))
  saved = await app.save(file)
  expect(pocket(saved).x, 'stored relative to the bin').toBeCloseTo(typed - binCenterX, 3)
  expect(pocket(saved).groupId).toBe(bin.id)

  // Typed far enough to leave the bin: the pocket is unassigned and the
  // field still shows what was typed.
  const outside = Math.round(bin.x + bin.width + 30)
  await xValue.getByRole('button').click()
  await xValue.locator('input').fill(String(outside))
  await xValue.locator('input').press('Enter')
  await expect(xValue.getByRole('button')).toHaveText(fixed(outside))
  await expect(frame('Bin')).toHaveCount(0)
  saved = await app.save(file)
  expect(pocket(saved).groupId, 'left the bin').toBeNull()
  expect(pocket(saved).x, 'stored on the canvas').toBeCloseTo(outside, 3)

  expect(app.errors).toEqual([])
})

test('a pocket position reads at the point chosen for it', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'reference.gfstudio')
  const field = (label: 'X' | 'Y'): ReturnType<typeof page.locator> => app.propertyField(label)
  const type = async (label: 'X' | 'Y', value: number): Promise<void> => {
    await field(label).getByRole('button').click()
    await field(label).locator('input').fill(String(value))
    await field(label).locator('input').press('Enter')
  }
  const point = (name: string): ReturnType<typeof page.getByRole> =>
    page
      .getByRole('radiogroup', { name: 'Reference point' })
      .getByRole('radio', { name, exact: true })
  const fixed = (n: number): string => n.toFixed(1).replace(/^-(0\.0)$/, '$1')

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)

  // A loose rectangle, which also calibrates world→screen. It is on the canvas, Y up.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const loose = saved.layoutSnapshot.shapes[0]
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  const w = loose.width!
  const h = loose.height!

  // The center is the default.
  await expect(point('Center')).toBeChecked()
  await expect(field('X').getByRole('button')).toHaveText(fixed(loose.x))
  await expect(field('Y').getByRole('button')).toHaveText(fixed(-loose.y))

  // The arrow keys move through the points as a grid: down a row, right a column. Space picks.
  await point('Center').focus()
  await page.keyboard.press('ArrowDown')
  await expect(point('Bottom')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(point('Bottom right')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(point('Bottom right'), 'a row ends at its last point').toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(point('Top right')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(point('Top right')).toBeChecked()
  // An arrow with a modifier is a shortcut, not a move through the points.
  await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft')
  await expect(point('Top right')).toBeFocused()
  await page.keyboard.press('Shift+ArrowDown')
  await expect(point('Top right')).toBeFocused()

  // The top-left corner: half the width left, half the height up.
  await point('Top left').click()
  await expect(field('X').getByRole('button')).toHaveText(fixed(loose.x - w / 2))
  await expect(field('Y').getByRole('button')).toHaveText(fixed(-loose.y + h / 2))

  // A typed X puts that corner there.
  const x = Math.round(loose.x - w / 2) + 5
  await type('X', x)
  await expect(field('X').getByRole('button')).toHaveText(fixed(x))
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].x, 'the corner is at the typed X').toBeCloseTo(x + w / 2, 3)
  expect(saved.layoutSnapshot.shapes[0].y, 'Y untouched').toBeCloseTo(loose.y, 3)

  // A pocket in the bin, measured from the bin's corner, at its bottom-right corner.
  const bin = saved.layoutSnapshot.groups[0]
  await app.selectTool('rectangle')
  await app.drag(
    toScreen({ x: bin.x + bin.width * 0.2, y: bin.y - bin.height * 0.7 }),
    toScreen({ x: bin.x + bin.width * 0.4, y: bin.y - bin.height * 0.5 })
  )
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const pocket = saved.layoutSnapshot.shapes.find((s) => s.id !== loose.id)!
  expect(pocket.groupId).toBe(bin.id)
  await page
    .getByRole('radiogroup', { name: 'Relative to' })
    .getByRole('radio', { name: 'Bin' })
    .click()
  // The choice of point is kept from one pocket to the next.
  await expect(point('Top left')).toBeChecked()
  await point('Bottom right').click()
  const right = pocket.x + pocket.width! / 2 + bin.width / 2
  const bottom = bin.height / 2 - (pocket.y + pocket.height! / 2)
  await expect(field('X').getByRole('button')).toHaveText(fixed(right))
  await expect(field('Y').getByRole('button')).toHaveText(fixed(bottom))

  // A typed Y puts the bottom edge there.
  const y = Math.round(bottom) + 3
  await type('Y', y)
  await expect(field('Y').getByRole('button')).toHaveText(fixed(y))
  saved = await app.save(file)
  const moved = saved.layoutSnapshot.shapes.find((s) => s.id === pocket.id)!
  expect(moved.y + pocket.height! / 2, 'the bottom edge is at the typed Y').toBeCloseTo(
    bin.height / 2 - y,
    3
  )
  expect(moved.x, 'X untouched').toBeCloseTo(pocket.x, 3)

  expect(app.errors).toEqual([])
})

test('a bin resized into its neighbor moves to make room', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'resize.gfstudio')
  /** The leftmost bin: where it is and how wide. */
  const firstBin = async (): Promise<{ x: number; width: number }> => {
    const { groups } = (await app.save(file)).layoutSnapshot
    const { x, width } = [...groups].sort((a, b) => a.x - b.x)[0]
    return { x, width }
  }

  // Two 1×1 bins: the second lands one grid unit to the right of the first.
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  const start = await firstBin()
  const unit = start.width

  // With the first bin selected, the size grid in its properties is its own.
  await app.row('Bin 1').click()

  // Two wide only touches the second bin: it grows where it is, and nothing is said.
  await app.pickSize(2, 1)
  expect(await firstBin(), 'grows to meet its neighbor').toEqual({ x: start.x, width: unit * 2 })
  await expect(page.getByText('Bin 1 moved to make room')).toHaveCount(0)

  // Three wide would cover it. The bin grows the other way: one unit left, and says so.
  await app.pickSize(3, 1)
  await expect(page.getByText('Bin 1 moved to make room')).toBeVisible()
  expect(await firstBin(), 'three wide, one unit left').toEqual({
    x: start.x - unit,
    width: unit * 3
  })
  await expect(page.getByText('Not enough room to resize')).toHaveCount(0)

  // The move and the new size are one step to undo.
  await page.keyboard.press('ControlOrMeta+z')
  expect(await firstBin(), 'back where and as it was').toEqual({ x: start.x, width: unit * 2 })

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('bins added from the size grid fill rows and never overlap', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'rows.gfstudio')

  await page.getByRole('button', { name: 'New project' }).click()
  for (let i = 0; i < 7; i++) {
    await app.addBin(1, 1)
    await app.expectBinCount(i + 1)
  }
  const { groups } = (await app.save(file)).layoutSnapshot
  const unit = groups[0].width

  // Six fit in a row with a unit between them. The seventh starts the next row.
  const places = groups.map((g) => `${g.x / unit},${g.y / unit}`)
  expect(places).toEqual(['0,0', '2,0', '4,0', '6,0', '8,0', '10,0', '0,2'])

  // Deleting one leaves a gap, and the next bin goes there.
  await app.row('Bin 3').click()
  await app.commandButton('deleteSelected').click()
  await app.expectBinCount(6)
  await app.addBin(1, 1)
  await app.expectBinCount(7)
  const refilled = (await app.save(file)).layoutSnapshot.groups
  expect(refilled.filter((g) => g.x === 4 * unit && g.y === 0)).toHaveLength(1)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('rows in the sidebar select with Shift and Cmd or Ctrl', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)
  const selectedRows = app.selectedRows

  await page.getByRole('button', { name: 'New project' }).click()
  for (const y of [200, 300, 400]) {
    await app.selectTool('rectangle')
    await app.drag({ x: 700, y }, { x: 760, y: y + 40 })
  }
  await app.expectShapeCount(3)

  // A plain click selects one row. Shift reaches from it to the row clicked.
  await row('Rectangle 1').click()
  await expect(selectedRows).toHaveCount(1)
  await row('Rectangle 3').click({ modifiers: ['Shift'] })
  await expect(selectedRows).toHaveCount(3)

  // Cmd or Ctrl takes one row out of the selection.
  await row('Rectangle 2').click({ modifiers: ['ControlOrMeta'] })
  await expect(selectedRows).toHaveCount(2)
  await app.expectRowSelected(row('Rectangle 2'), false)

  // The canvas has the same selection: Delete removes the two selected shapes.
  await page.keyboard.press('Delete')
  await app.expectShapeCount(1)
  await expect(row('Rectangle 2')).toBeVisible()

  // The three shapes again, for the checks of the rows themselves.
  await app.menu('undo')
  await app.expectShapeCount(3)

  // ── A long name is cut on one line, and the row is no taller for it ────────
  const long = 'A name of sixty characters for a pocket, to cut on one line.'
  expect(long).toHaveLength(60)
  await row('Rectangle 2').dblclick()
  await page.keyboard.type(long)
  await page.keyboard.press('Enter')
  const longRow = row(long)
  await expect(longRow).toBeVisible()
  // Enter leaves the keyboard on the row that was named.
  await expect(longRow).toBeFocused()
  const cut = (await longRow.boundingBox())!
  const short = (await row('Rectangle 1').boundingBox())!
  expect(cut.height, 'one line').toBe(short.height)
  expect(cut.width).toBe(short.width)
  const name = longRow.getByText(long, { exact: true })
  expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth), 'the name is cut').toBe(true)
  // Its type and its warning are still there to read, inside the row.
  for (const part of [longRow.getByText('Rectangle', { exact: true }), longRow.getByText('⚠')]) {
    await expect(part).toBeVisible()
    const box = (await part.boundingBox())!
    expect(box.width).toBeGreaterThan(0)
    expect(box.x).toBeGreaterThanOrEqual(cut.x)
    expect(box.x + box.width).toBeLessThanOrEqual(cut.x + cut.width)
    expect(box.y).toBeGreaterThanOrEqual(cut.y)
    expect(box.y + box.height).toBeLessThanOrEqual(cut.y + cut.height)
  }
  // All of the name is there for a screen reader, and in a tooltip. A name that fits has none.
  await expect(longRow).toHaveAccessibleName(new RegExp(`^${escapeRegExp(long)} Rectangle`))
  // The name that fits is pointed at first, so it has had its turn by the time the cut one has
  // its tooltip.
  const fits = row('Rectangle 1').getByText('Rectangle 1', { exact: true })
  await fits.hover()
  await name.hover()
  await expect(name).toHaveAttribute('title', long)
  await expect(fits).not.toHaveAttribute('title')
  // Esc in the field keeps the old name, and leaves the keyboard on the row too.
  await longRow.dblclick()
  await page.keyboard.type('Oops')
  await page.keyboard.press('Escape')
  await expect(longRow).toBeFocused()
  await app.menu('undo')
  await expect(row('Rectangle 2')).toBeVisible()

  // ── No space between two rows: a right-click there is on one of them ───────
  const upper = (await row('Rectangle 1').boundingBox())!
  const lower = (await row('Rectangle 2').boundingBox())!
  expect(upper.y + upper.height, 'the rows touch').toBeCloseTo(lower.y, 1)
  // The last line of the upper row. With the menu open the page behind it is hidden from
  // lookups by role, so the selected row is found by its attribute.
  await page.mouse.click(upper.x + upper.width / 2, lower.y - 0.5, { button: 'right' })
  await expect(app.menus).toBeVisible()
  await expect(selectedRows).toHaveCount(1)
  await expect(selectedRows).toHaveText(/^Rectangle 1/)
  await page.keyboard.press('Escape')
  await expect(app.menus).toHaveCount(0)
  // The first line of the lower one. The menu acts on that row: Delete removes it, and the
  // keyboard is on the row in its place, as after the Delete key.
  await page.mouse.click(lower.x + lower.width / 2, lower.y + 0.5, { button: 'right' })
  await expect(selectedRows).toHaveCount(1)
  await expect(selectedRows).toHaveText(/^Rectangle 2/)
  await app.menuItem('delete', { exact: true }).click()
  await app.expectShapeCount(2)
  await expect(row('Rectangle 2')).toHaveCount(0)
  await expect(row('Rectangle 3')).toBeFocused()
  await app.menu('undo')
  await app.expectShapeCount(3)
  // A right-click on another row while a row's menu is open moves the menu to that row, and
  // Delete then acts on it and leaves the keyboard on the row in its place.
  await row('Rectangle 1').click({ button: 'right' })
  await expect(app.menus).toBeVisible()
  const middleOfLower = { x: lower.x + lower.width / 2, y: lower.y + lower.height / 2 }
  // A right-click in the first moment after a menu opens did nothing when this was written, so
  // it is repeated until it takes.
  await expect(async () => {
    await page.mouse.click(middleOfLower.x, middleOfLower.y, { button: 'right' })
    await expect(selectedRows).toHaveText(/^Rectangle 2/, { timeout: 1000 })
  }).toPass()
  await expect(selectedRows).toHaveCount(1)
  await expect(app.menus).toBeVisible()
  await app.menuItem('delete', { exact: true }).click()
  await app.expectShapeCount(2)
  await expect(row('Rectangle 3')).toBeFocused()
  await app.menu('undo')
  await app.expectShapeCount(3)

  // ── From the keyboard: the list is one Tab stop, and the arrow keys move between its rows ──
  await row('Rectangle 1').click()
  await expect(row('Rectangle 1')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(row('Rectangle 2')).toBeFocused()
  await page.keyboard.press('End')
  await expect(row('Rectangle 3')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(row('Rectangle 1')).toBeFocused()
  // Moving selects nothing.
  await expect(selectedRows).toHaveCount(1)
  await app.expectRowSelected(row('Rectangle 1'))
  // Tab from the first row leaves the list, not for its second row, and Shift+Tab is back in it.
  await page.keyboard.press('Tab')
  await expect(app.rows.and(page.locator(':focus'))).toHaveCount(0)
  await page.keyboard.press('Shift+Tab')
  await expect(row('Rectangle 1')).toBeFocused()

  // Space adds the row the keyboard is on to the selection, and Enter picks it alone.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await expect(selectedRows).toHaveCount(2)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(selectedRows).toHaveCount(1)
  await app.expectRowSelected(row('Rectangle 3'))
  // It is the canvas's selection: Properties is that shape's, and Delete removes it. The
  // keyboard is on another row by then, and stays there.
  await expect(app.properties.getByRole('textbox', { name: 'Shape name' })).toHaveValue(
    'Rectangle 3'
  )
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Delete')
  await app.expectShapeCount(2)
  await expect(row('Rectangle 3')).toHaveCount(0)
  await expect(row('Rectangle 2')).toBeFocused()
  // A row deleted with the keyboard on it hands the keyboard to the row in its place.
  await page.keyboard.press('Enter')
  await app.expectRowSelected(row('Rectangle 2'))
  await page.keyboard.press('Delete')
  await app.expectShapeCount(1)
  await expect(row('Rectangle 1')).toBeFocused()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('work on the canvas leaves the keyboard out of the lists', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)
  const file = join(app.dir, 'keyboard.gfstudio')
  /** Two frames on: a row that takes the keyboard does so a frame after its list changes. */
  const settle = (): Promise<void> =>
    page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done()))
        )
    )
  /** The keyboard is on no row, so Space, pressed next, selects nothing. */
  const expectNoRowHasKeyboard = async (when: string): Promise<void> => {
    await settle()
    await expect(app.rows.and(page.locator(':focus')), when).toHaveCount(0)
    const selected = await app.selectedRows.count()
    await page.keyboard.press('Space')
    await settle()
    await expect(app.selectedRows, when).toHaveCount(selected)
  }
  /** Waits long enough since the last click for the next one not to be a double-click. */
  const apart = (): Promise<void> => page.waitForTimeout(500)
  /** The middle of the rectangle drawn at this height. */
  const rectangleAt = (y: number): { x: number; y: number } => ({ x: 730, y: y + 20 })
  const draw = async (y: number): Promise<void> => {
    await app.selectTool('rectangle')
    await app.drag({ x: 700, y }, { x: 760, y: y + 40 })
  }

  await page.getByRole('button', { name: 'New project' }).click()
  for (const y of [200, 300, 400]) await draw(y)
  await app.expectShapeCount(3)

  // ── A row that had the keyboard is moved in its list by undo ────────────────
  await row('Rectangle 1').click()
  await row('Rectangle 3').click({ modifiers: ['ControlOrMeta'] })
  await page.keyboard.press('ControlOrMeta+g')
  await expect(row('Group 1')).toBeVisible()
  await row('Rectangle 3').click()
  await expect(row('Rectangle 3')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(row('Group 1')).toHaveCount(0)
  // Then the canvas is worked on: the shape is selected there, and deleted.
  await page.mouse.click(rectangleAt(400).x, rectangleAt(400).y)
  await app.expectRowSelected(row('Rectangle 3'))
  await page.keyboard.press('Delete')
  await app.expectShapeCount(2)
  await expectNoRowHasKeyboard('a row moved by undo, then deleted on the canvas')

  // ── A group made with the keyboard on a row, then deleted on the canvas ─────
  await row('Rectangle 1').click()
  await row('Rectangle 2').click({ modifiers: ['Shift'] })
  await page.keyboard.press('ControlOrMeta+g')
  await expect(row('Group 1')).toBeVisible()
  // The command leaves the keyboard on a row, a frame later.
  await settle()
  await expect(app.rows.and(page.locator(':focus'))).toHaveCount(1)
  await page.mouse.click(900, 250)
  await expect(app.selectedRows).toHaveCount(0)
  await apart()
  await page.mouse.click(rectangleAt(200).x, rectangleAt(200).y)
  await expect(app.selectedRows).not.toHaveCount(0)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  await expectNoRowHasKeyboard('a group deleted on the canvas')
  // Undo brings the rows back, and none of them takes the keyboard.
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectShapeCount(2)
  await expectNoRowHasKeyboard('rows brought back by undo')

  // ── The row with the keyboard is taken away by undo ─────────────────────────
  await draw(500)
  await app.expectShapeCount(3)
  // The new shape is the one selected.
  await app.selectedRows.click()
  await expect(app.selectedRows).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectShapeCount(2)
  await page.mouse.click(900, 250)
  await apart()
  await page.mouse.click(rectangleAt(200).x, rectangleAt(200).y)
  await expect(app.selectedRows).not.toHaveCount(0)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  await expectNoRowHasKeyboard('a row taken away by undo, then the rest deleted on the canvas')
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectShapeCount(2)
  await expectNoRowHasKeyboard('rows brought back by undo, after one was taken away by it')

  // ── The lists are replaced: the same project opened again, then a new one ───
  await app.save(file)
  await row('Rectangle 2').click()
  await expect(row('Rectangle 2')).toBeFocused()
  await app.stubOpenDialog(file)
  await app.menu('openProject')
  await app.expectShapeCount(2)
  await page.mouse.click(900, 250)
  await apart()
  await page.mouse.click(rectangleAt(300).x, rectangleAt(300).y)
  await expect(app.selectedRows).not.toHaveCount(0)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  await expectNoRowHasKeyboard('a project opened again, then its shapes deleted on the canvas')
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectShapeCount(2)
  await app.save(file)
  await row('Rectangle 1').click()
  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await app.expectShapeCount(0)

  // ── A pocket whose row had the keyboard is moved to another bin on the canvas ─
  await app.addBin(2, 2)
  await app.addBin(2, 2)
  await app.expectBinCount(2)
  // A loose rectangle, to find places on screen from the saved file.
  const [looseFrom, looseTo] = [
    { x: 860, y: 140 },
    { x: 900, y: 170 }
  ]
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].groupId, 'the rectangle is in no bin').toBeNull()
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], looseFrom, looseTo)
  const [first, second] = saved.layoutSnapshot.groups.map((bin) =>
    toScreen({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })
  )
  await app.selectTool('rectangle')
  await app.drag({ x: first.x - 15, y: first.y - 15 }, { x: first.x + 15, y: first.y + 15 })
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const pocketIn = (project: SavedProject): string | null | undefined =>
    project.layoutSnapshot.shapes.find(({ metadata }) => metadata?.name === 'Rectangle 2')?.groupId
  expect(pocketIn(saved), 'the pocket is in the first bin').toBe(saved.layoutSnapshot.groups[0].id)
  await row('Rectangle 2').click()
  await expect(row('Rectangle 2')).toBeFocused()
  await app.drag(first, second)
  saved = await app.save(file)
  expect(pocketIn(saved), 'and then in the second').toBe(saved.layoutSnapshot.groups[1].id)
  await apart()
  await page.mouse.click(second.x, second.y)
  await app.expectRowSelected(row('Rectangle 2'))
  await page.keyboard.press('Delete')
  await app.expectShapeCount(1)
  await expectNoRowHasKeyboard('a pocket moved to another bin, then deleted on the canvas')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('bins and shapes can be renamed', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)

  // In Bin properties: type a name and press Enter.
  const binName = page.getByRole('textbox', { name: 'Bin name' })
  await expect(binName).toHaveValue('Bin 1')
  await binName.fill('Screws')
  await binName.press('Enter')
  await expect(row('Screws')).toBeVisible()

  // A rename is one undo step. Undo also clears the selection, so the panel closes.
  await app.menu('undo')
  await expect(row('Bin 1')).toBeVisible()
  await app.expectBinCount(1)

  // Double-click a row to rename it in place. The field takes the keyboard.
  await row('Bin 1').dblclick()
  await page.keyboard.type('Nails')
  await page.keyboard.press('Enter')
  await expect(row('Nails')).toBeVisible()
  // Enter leaves the keyboard on the row, for the arrow keys to go on from.
  await expect(row('Nails')).toBeFocused()

  // Esc keeps the old name, and so does an empty one.
  await row('Nails').dblclick()
  await page.keyboard.type('Oops')
  await page.keyboard.press('Escape')
  await expect(row('Nails')).toBeVisible()
  await expect(row('Nails')).toBeFocused()
  await binName.fill('')
  await binName.press('Enter')
  await expect(binName).toHaveValue('Nails')

  // Shapes rename the same way, and typing in the field does not delete the shape.
  await app.selectTool('rectangle')
  await app.drag({ x: 700, y: 300 }, { x: 780, y: 360 })
  await app.expectShapeCount(1)
  const shapeName = page.getByRole('textbox', { name: 'Shape name' })
  await shapeName.fill('Calipers')
  await shapeName.press('Backspace')
  await shapeName.press('Enter')
  await expect(row('Caliper')).toBeVisible()
  await app.expectShapeCount(1)

  // Saving while a name is still being typed keeps the name: no Enter, straight to save.
  const file = join(app.dir, 'renamed.gfstudio')
  await app.stubSaveDialog(file)
  await shapeName.fill('Wrench')
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+s`)
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  const saved = JSON.parse(await readFile(file, 'utf8')) as SavedProject
  expect(saved.layoutSnapshot.shapes[0].metadata?.name, 'the typed name is in the file').toBe(
    'Wrench'
  )

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('cut, copy and paste bins and shapes', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'clipboard.gfstudio')
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
  const editItem = async (id: CommandId): Promise<ReturnType<typeof page.getByRole>> => {
    await app.openMenu('edit')
    return app.menuItem(id)
  }

  await page.getByRole('button', { name: 'New project' }).click()

  // Nothing to paste or copy yet.
  await expect(await editItem('paste')).toBeDisabled()
  await expect(app.menuItem('copy')).toBeDisabled()
  await page.keyboard.press('Escape')

  // A bin with a pocket in it. Find the pocket's bin from the saved file.
  await app.addBin(2, 2)
  await app.selectTool('rectangle')
  await app.drag({ x: 400, y: 600 }, { x: 440, y: 640 })
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].groupId, 'pocket is in the bin').not.toBeNull()

  // Copy the bin and paste it: a second bin with its own pocket, clear of the first.
  await app.row('Bin 1').click()
  await page.keyboard.press(`${mod}+c`)
  await page.keyboard.press(`${mod}+v`)
  await app.expectBinCount(2)
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const [first, second] = [...saved.layoutSnapshot.groups].sort((a, b) => a.x - b.x)
  expect(second.x, 'pasted bin is clear of the first').toBeGreaterThanOrEqual(first.x + first.width)
  expect(second.childIds, 'pasted bin has its own pocket').toHaveLength(1)
  expect(first.childIds).toHaveLength(1)
  expect(second.childIds[0]).not.toBe(first.childIds[0])
  await expect(app.row('Bin 1 copy')).toBeVisible()

  // The paste is one undo step, and redo brings it back.
  await app.menu('undo')
  await app.expectBinCount(1)
  await app.expectShapeCount(1)
  await app.menu('redo')
  await app.expectBinCount(2)
  await app.expectShapeCount(2)

  // Cut the copy from the menu: it goes, pocket and all.
  await app.row('Bin 1 copy').click()
  await (await editItem('cut')).click()
  await app.expectBinCount(1)
  await app.expectShapeCount(1)

  // Copy the pocket on its own and paste it: the copy lands beside it, in the same bin.
  await app.row('Rectangle 1').click()
  await (await editItem('copy')).click()
  await (await editItem('paste')).click()
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const [bin] = saved.layoutSnapshot.groups
  expect(bin.childIds, 'the pasted pocket joins the bin it lands in').toHaveLength(2)
  const [original, copy] = saved.layoutSnapshot.shapes
  expect(copy.x, 'the paste lands beside the original').not.toBe(original.x)

  // Typing in a field keeps the keys for the text.
  const binName = page.getByRole('textbox', { name: 'Bin name' })
  await app.row('Bin 1').click()
  await binName.focus()
  await page.keyboard.press(`${mod}+a`)
  await page.keyboard.press(`${mod}+v`)
  await app.expectShapeCount(2)
  await app.expectBinCount(1)
  await page.keyboard.press('Escape')

  // Select all picks the bin with its pockets, and only the bin is shown as selected.
  await page.keyboard.press(`${mod}+a`)
  await expect(app.selectedRows).toHaveCount(1)
  await app.expectRowSelected(app.row('Bin 1'))

  // Delete takes the bin with everything in it, as one undo step.
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  await app.expectBinCount(0)
  await app.menu('undo')
  await app.expectBinCount(1)
  await app.expectShapeCount(2)

  // A cut bin pastes back where it was.
  const before = (await app.save(file)).layoutSnapshot.groups[0]
  await app.row('Bin 1').click()
  await page.keyboard.press(`${mod}+x`)
  await app.expectShapeCount(0)
  await page.keyboard.press(`${mod}+v`)
  await app.expectBinCount(1)
  await app.expectShapeCount(2)
  const after = (await app.save(file)).layoutSnapshot.groups[0]
  expect({ x: after.x, y: after.y }, 'cut and paste puts the bin back').toEqual({
    x: before.x,
    y: before.y
  })
  expect(after.childIds).toHaveLength(2)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('right-click a bin or shape for its menu', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)
  const menuItem = (id: CommandId | MenuId): ReturnType<typeof page.getByRole> =>
    app.menuItem(id, { exact: true })
  const selectedRows = app.selectedRows
  const emptyCanvas = { x: 900, y: 250 }

  // A bin with a pocket in it.
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.selectTool('rectangle')
  await app.drag({ x: 400, y: 600 }, { x: 440, y: 640 })
  await app.expectShapeCount(1)

  // In the sidebar: a right-click selects the row and opens the menu.
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y)
  await expect(selectedRows).toHaveCount(0)
  // While the menu is open the page behind it is hidden from lookups by role, so the
  // selected row is counted by its attribute instead.
  await row('Bin 1').click({ button: 'right' })
  await expect(selectedRows).toHaveCount(1)
  await menuItem('duplicate').click()
  await app.expectBinCount(2)
  await app.expectShapeCount(2)

  await row('Bin 1 copy').click({ button: 'right' })
  await menuItem('delete').click()
  await app.expectBinCount(1)
  await app.expectShapeCount(1)
  // The keyboard is on the row in its place, as after the Delete key.
  await expect(row('Bin 1')).toBeFocused()

  // On the canvas: a right-click on the pocket selects it. Rename types in the sidebar row.
  await page.mouse.click(420, 620, { button: 'right' })
  await expect(selectedRows).toHaveText(/^Rectangle 1/)
  await menuItem('rename').click()
  // The rename starts once the menu has closed. The row's field is the first of the two.
  await expect(page.getByRole('textbox', { name: 'Shape name' }).first()).toBeFocused()
  await page.keyboard.type('Slot')
  await page.keyboard.press('Enter')
  await expect(row('Slot')).toBeVisible()
  await expect(row('Slot')).toBeFocused()

  // On empty canvas nothing is selected, so only what needs no selection is offered.
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y, { button: 'right' })
  await expect(selectedRows).toHaveCount(0)
  await expect(menuItem('paste')).toBeVisible()
  await expect(menuItem('rename')).toHaveCount(0)
  await expect(menuItem('delete')).toHaveCount(0)
  await menuItem('selectAll').click()
  await app.expectRowSelected(row('Bin 1'))

  // A drawing tool keeps its clicks: no menu.
  await app.selectTool('rectangle')
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y, { button: 'right' })
  await expect(app.menus).toHaveCount(0)
  await app.selectTool('select')

  // With the bin selected, a right-click on its pocket keeps the bin selected: Delete takes
  // the bin and the pocket, not the pocket alone.
  await row('Bin 1').click()
  await page.mouse.click(420, 620, { button: 'right' })
  await expect(selectedRows).toHaveText(/^Bin 1/)
  await menuItem('copy').click()

  // What was copied is still there after the lists have gone away and come back.
  await app.switchTo('review')
  await app.switchTo('layout')
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y, { button: 'right' })
  await menuItem('paste').click()
  await app.expectBinCount(2)
  await app.expectShapeCount(2)

  // After a right-click, an ordinary drag still moves a shape: the menu did not leave the
  // canvas thinking a button was held.
  const file = join(app.dir, 'menu.gfstudio')
  const before = (await app.save(file)).layoutSnapshot.shapes.find((s) => s.groupId !== null)!
  await page.mouse.click(420, 620, { button: 'right' })
  await page.keyboard.press('Escape')
  await app.drag({ x: 420, y: 620 }, { x: 440, y: 640 })
  const after = (await app.save(file)).layoutSnapshot.shapes.find((s) => s.id === before.id)!
  expect(after.x, 'the pocket moved').not.toBe(before.x)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the right-click menu changes with what is under it', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)
  const menuItem = (id: CommandId | MenuId): ReturnType<typeof page.getByRole> =>
    app.menuItem(id, { exact: true })
  const lip = app.menuCheckbox('stackingLip')
  const emptyCanvas = { x: 900, y: 250 }
  const file = join(app.dir, 'menu-target.gfstudio')
  /** The bins as saved, with what the menu changes about them. */
  const bins = async (): Promise<
    Array<{ x: number; y: number; width: number; height: number; hasLip: boolean }>
  > => {
    const saved = (await app.save(file)) as unknown as {
      layoutSnapshot: {
        groups: Array<{
          x: number
          y: number
          width: number
          height: number
          metadata: { hasLip: boolean }
        }>
      }
    }
    return saved.layoutSnapshot.groups.map(({ x, y, width, height, metadata }) => ({
      x,
      y,
      width,
      height,
      hasLip: metadata.hasLip
    }))
  }

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  const [first] = await bins()

  // ── Empty canvas: a bin where the pointer is, and the view. Nothing that needs a selection.
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y)
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y, { button: 'right' })
  await expect(menuItem('resetView')).toBeVisible()
  await expect(menuItem('rename')).toHaveCount(0)
  await expect(menuItem('cut')).toHaveCount(0)
  await expect(lip).toHaveCount(0)
  await menuItem('addBinHere').click()
  await app.expectBinCount(2)
  const here = (await bins())[1]
  expect({ width: here.width, height: here.height }, 'one grid square').toEqual({
    width: 42,
    height: 42
  })
  // A bin above or left of the origin has a remainder of -0.
  expect(Math.abs(here.x % 42), 'on the grid').toBe(0)
  expect(Math.abs(here.y % 42), 'on the grid').toBe(0)

  // The same square is now taken.
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y, { button: 'right' })
  await expect(lip, 'the right-click selected the new bin').toBeVisible()
  await page.keyboard.press('Escape')

  // ── A bin, from its row: its stacking lip, and an empty bin beside it. No "here".
  await row('Bin 1').click({ button: 'right' })
  await expect(menuItem('addBinHere')).toHaveCount(0)
  await expect(menuItem('resetView')).toHaveCount(0)
  await expect(lip).toBeChecked()
  await lip.click()
  expect((await bins())[0].hasLip, 'lip turned off').toBe(false)

  await row('Bin 1').click({ button: 'right' })
  await expect(lip).not.toBeChecked()
  await menuItem('addBinBeside').click()
  await app.expectBinCount(3)
  expect((await bins())[2], 'same size, against the right edge, like the bin it is beside').toEqual(
    {
      x: first.x + first.width,
      y: first.y,
      width: first.width,
      height: first.height,
      hasLip: false
    }
  )

  // ── Shapes: align and distribute. Three rectangles of one size, each further right.
  const starts = [
    { x: 700, y: 420 },
    { x: 740, y: 500 },
    { x: 780, y: 580 }
  ]
  for (const start of starts) {
    await app.selectTool('rectangle')
    await app.drag(start, { x: start.x + 60, y: start.y + 40 })
  }
  await app.expectShapeCount(3)
  const shapeXs = async (): Promise<number[]> =>
    (await app.save(file)).layoutSnapshot.shapes.map((shape) => shape.x)
  const before = await shapeXs()
  expect(new Set(before).size, 'they start apart').toBe(3)

  await row('Rectangle 1').click()
  await row('Rectangle 3').click({ modifiers: ['Shift'] })
  // A right-click on one of the selected shapes keeps all three selected.
  await page.mouse.click(starts[0].x + 30, starts[0].y + 20, { button: 'right' })
  await expect(lip).toHaveCount(0)
  await menuItem('arrange').hover()
  await expect(menuItem('distribute-vertical')).toBeVisible()
  await menuItem('align-left').click()
  const after = await shapeXs()
  expect(new Set(after.map((x) => Math.round(x * 100))).size, 'left edges line up').toBe(1)
  expect(after[0], 'to the leftmost one').toBeCloseTo(Math.min(...before), 5)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a click takes the smallest shape under the pointer', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const selectedRows = app.selectedRows
  const center = { x: 710, y: 310 }
  const file = join(app.dir, 'stacking.gfstudio')
  const positions = async (): Promise<Array<{ x: number; y: number }>> =>
    (await app.save(file)).layoutSnapshot.shapes.map(({ x, y }) => ({ x, y }))

  await page.getByRole('button', { name: 'New project' }).click()

  // A small ellipse, then a large one drawn around it. Drawn last, the large one used to
  // sit on top and take every click.
  await app.selectTool('circle')
  await app.drag({ x: 700, y: 300 }, { x: 720, y: 320 })
  await app.selectTool('circle')
  await app.drag({ x: 660, y: 260 }, { x: 760, y: 360 })
  await app.expectShapeCount(2)
  await app.selectTool('select')

  // In the middle, both are under the pointer: the small one is taken.
  await page.mouse.click(center.x, center.y)
  await expect(selectedRows).toHaveText(/^Ellipse 1/)

  // Outside the small one, the large one. Below it, clear of the small one's rotate handle.
  await page.mouse.click(center.x, center.y + 35)
  await expect(selectedRows).toHaveText(/^Ellipse 2/)

  // A drag from the middle moves the small one and leaves the large one where it was, even
  // though the large one is the one selected.
  const before = await positions()
  await app.drag(center, { x: center.x + 20, y: center.y })
  const after = await positions()
  expect(after[0].x, 'the small ellipse moved').toBeGreaterThan(before[0].x)
  expect(after[1], 'the large ellipse did not').toEqual(before[1])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the history lists each step by what it did, and goes to the one clicked', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const panel = app.history
  const steps = app.historySteps
  const step = (name: string): ReturnType<typeof panel.getByRole> =>
    panel.getByRole('button', { name, exact: true })

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.selectTool('rectangle')
  await app.drag({ x: 400, y: 600 }, { x: 440, y: 640 })
  await app.expectShapeCount(1)
  await app.addBin(1, 1)
  await app.expectBinCount(2)

  // Newest first, each named for what it did, with the latest marked as where things are.
  await expect(panel).toHaveCount(0)
  await app.historyButton.click()
  await expect(steps).toHaveText(['Add Bin 2', 'Add Rectangle 1', 'Add Bin 1', 'Start'])
  await expect(step('Add Bin 2')).toHaveAttribute('aria-current', 'step')

  // Back two steps at once. The steps after it stay, marked as undone.
  await step('Add Bin 1').click()
  await app.expectBinCount(1)
  await app.expectShapeCount(0)
  await expect(step('Add Bin 1')).toHaveAttribute('aria-current', 'step')
  await expect(steps).toHaveText(['Add Bin 2Undone', 'Add Rectangle 1Undone', 'Add Bin 1', 'Start'])

  // Forward again to the newest.
  await steps.first().click()
  await app.expectBinCount(2)
  await app.expectShapeCount(1)
  await expect(steps).toHaveText(['Add Bin 2', 'Add Rectangle 1', 'Add Bin 1', 'Start'])

  // Undo from the keyboard moves the mark, and the list follows.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(step('Add Rectangle 1')).toHaveAttribute('aria-current', 'step')

  // Back to the start, then a new change: the steps that were undone are gone.
  await step('Start').click()
  await app.expectBinCount(0)
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  await expect(steps).toHaveText(['Add Bin 1', 'Start'])

  // The Edit menu hides it and shows it again.
  await app.menu('hideHistory')
  await expect(panel).toHaveCount(0)
  await app.menu('showHistory')
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: 'Close history' }).click()
  await expect(panel).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the right-click menu resizes a bin, sets a depth and moves a pocket', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)
  const menuItem = (id: CommandId | MenuId): ReturnType<typeof page.getByRole> =>
    app.menuItem(id, { exact: true })
  /**
   * Open a row's menu, and a submenu of it if one is named. The row is selected first: a
   * right-click on a pocket whose bin is selected keeps the bin, and gives the bin's menu.
   */
  const openMenu = async (name: string, submenu?: CommandId): Promise<void> => {
    await row(name).click()
    await row(name).click({ button: 'right' })
    if (submenu) await menuItem(submenu).hover()
  }
  const file = join(app.dir, 'menu-rest.gfstudio')
  type Saved = {
    layoutSnapshot: {
      groups: Array<{ id: string; width: number; metadata: { name: string; heightUnits: number } }>
      shapes: Array<{
        groupId: string | null
        metadata: { name: string; pocket?: { depth?: number } }
      }>
    }
  }
  const saved = async (): Promise<Saved['layoutSnapshot']> =>
    ((await app.save(file)) as unknown as Saved).layoutSnapshot

  // A bin with a pocket in it.
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.selectTool('rectangle')
  await app.drag({ x: 400, y: 600 }, { x: 440, y: 640 })
  await app.expectShapeCount(1)
  expect((await saved()).shapes[0].groupId, 'the rectangle is a pocket').not.toBeNull()

  // ── Bin: one column wider, one unit taller.
  await openMenu('Bin 1', 'size')
  await menuItem('addColumn').click()
  await openMenu('Bin 1', 'size')
  await menuItem('taller').click()
  const [bin1] = (await saved()).groups
  expect(bin1.width, 'three units wide').toBe(126)
  expect(bin1.metadata.heightUnits).toBe(4)

  // ── Pocket: half as deep as the bin allows. The item says how deep that is.
  await openMenu('Rectangle 1', 'depth')
  const half = app.menuItem('halfDepth')
  const halfDepth = Number((await half.textContent())!.match(/\(([\d.]+) mm\)/)![1])
  expect(halfDepth).toBeGreaterThan(5)
  await half.click()
  expect((await saved()).shapes[0].metadata.pocket?.depth).toBe(halfDepth)

  // Full depth keeps no depth of its own, so the pocket follows the bin.
  await openMenu('Rectangle 1', 'depth')
  await app.menuItem('fullDepth').click()
  expect((await saved()).shapes[0].metadata.pocket?.depth).toBeUndefined()

  // ── Pocket: to another bin, then out of every bin.
  await row('Bin 1').click({ button: 'right' })
  await menuItem('addBinBeside').click()
  await app.expectBinCount(2)
  await openMenu('Rectangle 1', 'moveToBin')
  // Its own bin is not somewhere to move it to.
  await expect(app.menuItemNamed('Bin 2', { exact: true })).toBeVisible()
  await expect(app.menuItemNamed('Bin 1', { exact: true })).toHaveCount(0)
  await app.menuItemNamed('Bin 2', { exact: true }).click()
  let layout = await saved()
  const bin2 = layout.groups.find((group) => group.metadata.name === 'Bin 2')!
  expect(layout.shapes[0].groupId, 'now in Bin 2').toBe(bin2.id)

  await row('Rectangle 1').click({ button: 'right' })
  await menuItem('takeOutOfBin').click()
  layout = await saved()
  expect(layout.shapes[0].groupId, 'in no bin').toBeNull()
  // Out of a bin it has no depth to set and no bin to leave.
  await row('Rectangle 1').click({ button: 'right' })
  await expect(menuItem('depth')).toHaveCount(0)
  await expect(menuItem('takeOutOfBin')).toHaveCount(0)

  // ── Empty canvas: what was copied goes where the pointer is.
  await menuItem('copy').click()
  await page.mouse.click(900, 250)
  await page.mouse.click(900, 250, { button: 'right' })
  await menuItem('pasteHere').click()
  await app.expectShapeCount(2)
  expect((await saved()).shapes.map((shape) => shape.metadata.name)).toEqual([
    'Rectangle 1',
    'Rectangle 1 copy'
  ])

  // ── Bin: Preview opens with only that bin checked and Export showing.
  await row('Bin 2').click({ button: 'right' })
  await menuItem('exportThisBin').click()
  await expect(page.getByRole('checkbox', { name: 'Export Bin 2' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Export Bin 1' })).not.toBeChecked()
  await expect(app.commandButton('exportAsStl')).toBeVisible()
  await expect(page.getByText('1 of 2 bins')).toBeVisible()

  expect(app.errors, 'no renderer errors').toEqual([])
})
