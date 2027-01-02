/**
 * @vitest-environment jsdom
 *
 * New project: the space it asks for, which can be left empty, "Fill with a baseplate" and the
 * line under it, and what Create is given for each.
 */
globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import { NO_SIZE_TO_FILL, ONE_SIDE_TO_FILL } from '@/lib/new-project-space'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import NewProjectDialog from '../settings/NewProjectDialog'
import type { NewProjectConfig } from '../settings/NewProjectDialog'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const UNIT = DEFAULT_GRIDFINITY_CONFIG.baseUnit
const CENTERED = { across: 'center', deep: 'middle' } as const

let root: Root
const onCreate = vi.fn<(config: NewProjectConfig) => void>()
const onOpenChange = vi.fn<(open: boolean) => void>()

const show = (open = true): Promise<void> =>
  act(async () =>
    root.render(<NewProjectDialog open={open} onOpenChange={onOpenChange} onCreate={onCreate} />)
  )

const dialog = (): HTMLElement => document.querySelector<HTMLElement>('[role="dialog"]')!
/** A number field while it is closed, by the start of its name. */
const field = (name: string): HTMLButtonElement =>
  dialog().querySelector<HTMLButtonElement>(`button[aria-label^="${name}"]`)!
const button = (name: string): HTMLButtonElement =>
  [...dialog().querySelectorAll('button')].find((one) => one.textContent === name)!
const nameField = (): HTMLInputElement => dialog().querySelector<HTMLInputElement>('input')!
const fill = (): HTMLButtonElement =>
  dialog().querySelector<HTMLButtonElement>('[role="checkbox"]')!
/** What the checkbox is described by: the line under it. */
const fillLine = (): string =>
  document.getElementById(fill().getAttribute('aria-describedby')!)!.textContent!
const isTicked = (): boolean => fill().getAttribute('aria-checked') === 'true'

const setText = (input: HTMLInputElement, text: string): void => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  set.call(input, text)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
const key = (target: HTMLElement, name: string, init = {}): Promise<void> =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }))
  })
/** Type into a number field and enter it. Empty text clears a side of the space. */
async function enter(closed: HTMLButtonElement, text: string): Promise<void> {
  await act(async () => closed.click())
  const input = dialog().querySelector<HTMLInputElement>('input[data-numeric-edit]')!
  await act(async () => setText(input, text))
  await key(input, 'Enter')
}
const setSize = async (width: string, depth: string): Promise<void> => {
  await enter(field('Space width'), width)
  await enter(field('Space depth'), depth)
}
const press = (name: string): Promise<void> => act(async () => button(name).click())
/** What the last Create made. */
const made = (): NewProjectConfig => onCreate.mock.lastCall![0]

beforeEach(async () => {
  onCreate.mockClear()
  onOpenChange.mockClear()
  localStorage.clear()
  useDrawerAlign.setState(CENTERED)
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await show()
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

describe('with no size typed', () => {
  it('asks for the space with both sides empty, and says what it is', () => {
    expect(dialog().textContent).toContain('Set the grid and the space for this project.')
    const space = dialog().querySelector('[role="group"]')!
    expect(document.getElementById(space.getAttribute('aria-labelledby')!)!.textContent).toBe(
      'Space'
    )
    expect(field('Space width').getAttribute('aria-label')).toBe('Space width, empty')
    expect(field('Space depth').getAttribute('aria-label')).toBe('Space depth, empty')
    expect(space.textContent).toContain('What the bins have to fit in: a drawer, a shelf or a box.')
    expect(space.textContent).toContain('Leave it empty to set it later.')
  })

  it('dims the checkbox, unticked, with the one thing that turns it back on', () => {
    expect(fill().disabled).toBe(true)
    expect(isTicked()).toBe(false)
    expect(fillLine()).toBe(NO_SIZE_TO_FILL)
    expect(fill().closest('label')!.textContent).toBe('Fill with a baseplate')
  })

  it('creates the project there was before there was a space to ask for', async () => {
    await press('Create')

    expect(onCreate).toHaveBeenCalledOnce()
    expect(made()).toMatchObject({ name: 'Untitled project', baseUnit: UNIT })
    expect('space' in made()).toBe(false)
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('creates it on Enter in the name, once for a key that is held', async () => {
    expect(document.activeElement).toBe(nameField())
    // The Enter that opened the dialog, still held down.
    await key(nameField(), 'Enter', { repeat: true })
    expect(onCreate).not.toHaveBeenCalled()

    await key(nameField(), 'Enter')
    expect(onCreate).toHaveBeenCalledOnce()
    expect('space' in made()).toBe(false)
  })
})

describe('with a width and a depth', () => {
  beforeEach(() => setSize('400', '300'))

  it('ticks the checkbox and says what it adds', () => {
    expect(field('Space width').getAttribute('aria-label')).toBe('Space width, 400.0mm')
    expect(fill().disabled).toBe(false)
    expect(isTicked()).toBe(true)
    expect(fillLine()).toBe('A 9×7 baseplate fits, centered in the space.')
  })

  it('creates the project with the space and its baseplate', async () => {
    await press('Create')

    expect(made().space).toEqual({ width: 400, depth: 300, fill: true, align: CENTERED })
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('creates it with the space alone once the checkbox is unticked', async () => {
    await act(async () => fill().click())
    expect(isTicked()).toBe(false)
    // The line still says what ticking it would add.
    expect(fillLine()).toBe('A 9×7 baseplate fits, centered in the space.')
    await press('Create')

    expect(made().space).toEqual({ width: 400, depth: 300, fill: false, align: CENTERED })
  })

  it('keeps the checkbox unticked while the size changes, and ticked likewise', async () => {
    await act(async () => fill().click())
    await enter(field('Space width'), '500')
    expect(isTicked()).toBe(false)

    await act(async () => fill().click())
    await enter(field('Space width'), '600')
    expect(isTicked()).toBe(true)
  })

  it('goes by the base unit the dialog shows', async () => {
    // The first number field is the base unit.
    await enter(dialog().querySelector<HTMLButtonElement>('button[data-numeric-field]')!, '50')
    expect(fillLine()).toBe('A 7×5 baseplate fits, centered in the space.')
    await press('Create')

    expect(made()).toMatchObject({ baseUnit: 50, space: { width: 400, depth: 300, fill: true } })
  })

  it('goes by where Fill space puts a baseplate', async () => {
    await act(async () => useDrawerAlign.setState({ across: 'left', deep: 'front' }))
    expect(fillLine()).toBe('A 9×7 baseplate fits, at the front left of the space.')
    await press('Create')

    expect(made().space?.align).toEqual({ across: 'left', deep: 'front' })
  })

  it('is empty again when a side is entered with its text deleted', async () => {
    await enter(field('Space width'), '')
    await enter(field('Space depth'), '')

    expect(field('Space width').getAttribute('aria-label')).toBe('Space width, empty')
    expect(fill().disabled).toBe(true)
    expect(fillLine()).toBe(NO_SIZE_TO_FILL)
    await press('Create')
    expect('space' in made()).toBe(false)
  })

  it('starts over each time it opens', async () => {
    await act(async () => fill().click())
    await show(false)
    await show()

    expect(field('Space width').getAttribute('aria-label')).toBe('Space width, empty')
    expect(field('Space depth').getAttribute('aria-label')).toBe('Space depth, empty')
    await setSize('400', '300')
    expect(isTicked()).toBe(true)
  })
})

describe('with a space no cell fits in', () => {
  beforeEach(() => setSize('400', '30'))

  it('dims the checkbox and says what to change', () => {
    expect(fill().disabled).toBe(true)
    expect(isTicked()).toBe(false)
    expect(fillLine()).toBe(
      `No ${UNIT} mm cell fits in the space. Make the space larger to fill it.`
    )
  })

  it('creates the project with the space alone', async () => {
    await press('Create')

    expect(made().space).toEqual({ width: 400, depth: 30, fill: false, align: CENTERED })
  })

  it('ticks the checkbox again once a cell fits', async () => {
    await enter(field('Space depth'), '300')

    expect(fill().disabled).toBe(false)
    expect(isTicked()).toBe(true)
  })
})

describe('with one side typed and the other empty', () => {
  const note = (): HTMLElement | null =>
    dialog().querySelector<HTMLElement>('[role="status"] [tabindex="-1"]')

  beforeEach(() => enter(field('Space width'), '400'))

  it('dims the checkbox, and says the one side that is left to enter', async () => {
    expect(fill().disabled).toBe(true)
    expect(fillLine()).toBe(ONE_SIDE_TO_FILL.depth)
    expect(fillLine()).toBe('Enter a depth to fill it.')
    expect(note()).toBeNull()

    await enter(field('Space width'), '')
    expect(fillLine()).toBe(NO_SIZE_TO_FILL)
    await enter(field('Space depth'), '300')
    expect(fillLine()).toBe('Enter a width to fill it.')
  })

  it('makes nothing on Create, and answers the press with what to do', async () => {
    await press('Create')

    expect(onCreate).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(note()!.textContent).toContain(
      'Enter a depth too, or clear the width to set the space later.'
    )
    expect(document.activeElement).toBe(note())
    expect(button('Create').getAttribute('aria-describedby')).toBe(note()!.id)

    // A second press is answered the same way.
    await act(async () => button('Create').focus())
    await press('Create')
    expect(onCreate).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(note())
  })

  it('names the side that is missing', async () => {
    await enter(field('Space width'), '')
    await enter(field('Space depth'), '300')
    await press('Create')

    expect(note()!.textContent).toContain(
      'Enter a width too, or clear the depth to set the space later.'
    )
  })

  it('takes the note away once the size changes, and then creates', async () => {
    await press('Create')
    await enter(field('Space depth'), '300')

    expect(note()).toBeNull()
    expect(button('Create').hasAttribute('aria-describedby')).toBe(false)
    await press('Create')
    expect(made().space).toMatchObject({ width: 400, depth: 300, fill: true })
  })

  it('creates with no space once the one side is cleared', async () => {
    await press('Create')
    await enter(field('Space width'), '')
    await press('Create')

    expect(onCreate).toHaveBeenCalledOnce()
    expect('space' in made()).toBe(false)
  })
})

it('keeps password managers and the browser’s suggestions off its fields', async () => {
  // The four that password managers go by are there, whatever value React writes for two.
  const off = (input: HTMLInputElement): unknown[] => [
    input.getAttribute('autocomplete'),
    input.hasAttribute('data-1p-ignore'),
    input.getAttribute('data-lpignore'),
    input.hasAttribute('data-bwignore'),
    input.getAttribute('data-form-type')
  ]
  const expected = ['off', true, 'true', true, 'other']

  expect(off(nameField())).toEqual(expected)
  await act(async () => field('Space width').click())
  expect(off(dialog().querySelector<HTMLInputElement>('input[data-numeric-edit]')!)).toEqual(
    expected
  )
})
