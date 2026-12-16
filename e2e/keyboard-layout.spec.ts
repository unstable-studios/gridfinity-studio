import { expect, test } from '@playwright/test'
import { StudioApp } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('the app can read the keyboard layout from the Keyboard Map API', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // The shortcuts read it to tell which letters the layout types (see `watchKeyboardLayout`).
  const read = await page.evaluate(async () => {
    const keyboard = (
      navigator as Navigator & {
        keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> }
      }
    ).keyboard
    if (typeof keyboard?.getLayoutMap !== 'function') return { api: false }
    try {
      const layout = await keyboard.getLayoutMap()
      return { api: true, keys: layout.size, keyX: layout.get('KeyX') ?? null }
    } catch (error) {
      return { api: true, error: String(error) }
    }
  })
  expect(read.api, 'navigator.keyboard.getLayoutMap is there').toBe(true)
  expect(read.error, 'the layout is read').toBeUndefined()
  expect(read.keys, 'what each key types').toBeGreaterThan(0)
  // This assumes a platform with a real keymap (xvfb, Windows, macOS) set to US, as CI's is.
  expect(read.keyX, 'the X key types x on a US layout').toBe('x')
  expect(app.errors, 'no renderer errors').toEqual([])
})
