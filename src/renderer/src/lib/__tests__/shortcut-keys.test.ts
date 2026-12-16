/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editCommandForKey } from '@/hooks/useEditCommands'
import { isJoinKey } from '@/hooks/useJoinBins'
import { historyCommandForKey } from '@/layout-engine/useEngineUndoRedo'
import { arrangeCommands, commandForKey } from '../arrange-commands'
import { fileCommandForKey } from '../file-keys'
import { setKeyboardLayout, watchKeyboardLayout } from '../canvas-keys'
import type { KeyPress } from '../canvas-keys'

const press = (key: string, code: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code,
  metaKey: true,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods
})

describe('the edit and join shortcuts', () => {
  it('follow the letter the layout types, so Command+J on Dvorak joins and doesn’t copy', () => {
    // On Dvorak, J is typed by the key where QWERTY has C.
    const dvorakJ = press('j', 'KeyC')
    expect(isJoinKey(dvorakJ)).toBe(true)
    expect(editCommandForKey(dvorakJ)).toBeUndefined()
  })

  it('copy with Command+C on Dvorak, typed by the key where QWERTY has I', () => {
    const dvorakC = press('c', 'KeyI')
    expect(editCommandForKey(dvorakC)).toBe('copy')
    expect(isJoinKey(dvorakC)).toBe(false)
  })

  it('take Ctrl as the command key, and the US key on a layout without Latin letters', () => {
    const ctrl = { metaKey: false, ctrlKey: true }
    expect(editCommandForKey(press('x', 'KeyX', ctrl))).toBe('cut')
    expect(editCommandForKey(press('м', 'KeyV', ctrl))).toBe('paste')
    expect(editCommandForKey(press('ф', 'KeyA', ctrl))).toBe('selectAll')
    expect(isJoinKey(press('о', 'KeyJ', ctrl))).toBe(true)
  })

  it('leave Shift, Alt and a press without the command key alone', () => {
    expect(editCommandForKey(press('c', 'KeyC', { shiftKey: true }))).toBeUndefined()
    expect(editCommandForKey(press('c', 'KeyC', { altKey: true }))).toBeUndefined()
    expect(editCommandForKey(press('c', 'KeyC', { metaKey: false }))).toBeUndefined()
    expect(isJoinKey(press('J', 'KeyJ', { shiftKey: true }))).toBe(false)
    expect(editCommandForKey(press('z', 'KeyZ'))).toBeUndefined()
  })
})

describe('undo and redo', () => {
  it('follow the letter the layout types: on QWERTZ, where Z and Y swap places', () => {
    expect(historyCommandForKey(press('z', 'KeyY'))).toBe('undo')
    expect(historyCommandForKey(press('y', 'KeyZ'))).toBe('redo')
  })

  it('redo with Shift and Z, or with Y, and Ctrl as the command key', () => {
    expect(historyCommandForKey(press('Z', 'KeyZ', { shiftKey: true }))).toBe('redo')
    expect(historyCommandForKey(press('z', 'KeyY', { shiftKey: true }))).toBe('redo')
    expect(historyCommandForKey(press('y', 'KeyY', { metaKey: false, ctrlKey: true }))).toBe('redo')
    expect(historyCommandForKey(press('z', 'KeyZ', { metaKey: false, ctrlKey: true }))).toBe('undo')
  })

  it('use the key’s place on a layout without Latin letters', () => {
    expect(historyCommandForKey(press('я', 'KeyZ'))).toBe('undo')
    expect(historyCommandForKey(press('Я', 'KeyZ', { shiftKey: true }))).toBe('redo')
    expect(historyCommandForKey(press('н', 'KeyY'))).toBe('redo')
  })

  it('leave Alt and a press without the command key alone', () => {
    expect(historyCommandForKey(press('z', 'KeyZ', { altKey: true }))).toBeUndefined()
    expect(historyCommandForKey(press('z', 'KeyZ', { metaKey: false }))).toBeUndefined()
    expect(historyCommandForKey(press('y', 'KeyY', { shiftKey: true }))).toBeUndefined()
  })
})

describe('the file shortcuts', () => {
  it('follow the letter the layout types: on Dvorak, S is where QWERTY has the semicolon', () => {
    expect(fileCommandForKey(press('s', 'Semicolon'))).toBe('save')
    expect(fileCommandForKey(press('S', 'Semicolon', { shiftKey: true }))).toBe('saveAs')
    expect(fileCommandForKey(press('n', 'KeyL'))).toBe('new')
    // The key QWERTY calls S types O on Dvorak: it opens, and doesn't save.
    expect(fileCommandForKey(press('o', 'KeyS'))).toBe('open')
    expect(fileCommandForKey(press(',', 'KeyW'))).toBe('preferences')
  })

  it('use the key’s place on a layout without Latin letters', () => {
    expect(fileCommandForKey(press('ы', 'KeyS'))).toBe('save')
    expect(fileCommandForKey(press('т', 'KeyN'))).toBe('new')
    // On Russian, the Comma key types б, and a comma takes Shift.
    expect(fileCommandForKey(press('б', 'Comma'))).toBe('preferences')
  })

  it('save as only with Shift, and leave Alt alone', () => {
    expect(fileCommandForKey(press('N', 'KeyN', { shiftKey: true }))).toBeUndefined()
    expect(fileCommandForKey(press('s', 'KeyS', { altKey: true }))).toBeUndefined()
    expect(fileCommandForKey(press('s', 'KeyS', { metaKey: false }))).toBeUndefined()
  })
})

describe('the shortcuts on layouts with Latin letters outside a–z', () => {
  const ctrl = { metaKey: false, ctrlKey: true }
  /** What every shortcut makes of a press: none of them, for a letter no shortcut has. */
  const matched = (e: KeyPress): unknown[] =>
    [
      editCommandForKey(e),
      isJoinKey(e) || undefined,
      historyCommandForKey(e),
      fileCommandForKey(e),
      commandForKey(arrangeCommands(null), e)?.id
    ].filter((command) => command !== undefined)

  afterEach(() => setKeyboardLayout(null))
  /** A keyboard layout: what some of its keys type with no modifier. */
  const layout = (keys: Record<string, string>): void =>
    setKeyboardLayout(new Map(Object.entries(keys)))

  it('leave a Latin letter that isn’t a–z alone, with the layout unknown', () => {
    // Turkish F types ö where QWERTY has X: Ctrl+ö doesn't cut.
    expect(matched(press('ö', 'KeyX', ctrl))).toEqual([])
    // Turkish Q types ö where QWERTY has the comma: Ctrl+ö doesn't open Preferences.
    expect(matched(press('ö', 'Comma', ctrl))).toEqual([])
    // Turkish F types ğ where QWERTY has E: Ctrl+Shift+Ğ doesn't distribute.
    expect(matched(press('Ğ', 'KeyE', { ...ctrl, shiftKey: true }))).toEqual([])
    // German types ü where QWERTY has [, and ß where it has the minus. No shortcut is on those
    // keys, so these only show that nothing new matches.
    expect(matched(press('ü', 'BracketLeft', ctrl))).toEqual([])
    expect(matched(press('ß', 'Minus', ctrl))).toEqual([])
  })

  it('still use the key’s place on Russian and Hebrew', () => {
    expect(editCommandForKey(press('ч', 'KeyX', ctrl))).toBe('cut')
    expect(editCommandForKey(press('ס', 'KeyX', ctrl))).toBe('cut')
    expect(fileCommandForKey(press('ת', 'Comma', ctrl))).toBe('preferences')
  })

  it('leave it alone where the layout types the US letter on a key of its own: Turkish', () => {
    // Turkish F: ö where US has X, x where US has the backslash, ğ where US has E, e on D.
    layout({ KeyX: 'ö', Backslash: 'x', KeyE: 'ğ', KeyD: 'e', Slash: ',' })
    expect(matched(press('ö', 'KeyX', ctrl))).toEqual([])
    expect(matched(press('Ğ', 'KeyE', { ...ctrl, shiftKey: true }))).toEqual([])
    expect(editCommandForKey(press('x', 'Backslash', ctrl))).toBe('cut')
    // Turkish Q: ö where US has the comma, and the comma where US has the backslash.
    layout({ Comma: 'ö', Backslash: ',', KeyX: 'x' })
    expect(matched(press('ö', 'Comma', ctrl))).toEqual([])
  })

  it('use the key’s place where the layout types the US letter on no key without AltGr', () => {
    // Turkmen: ü, ç and ý where US has X, C and V; x, c and v need AltGr.
    layout({ KeyX: 'ü', KeyC: 'ç', KeyV: 'ý', KeyZ: 'z' })
    expect(editCommandForKey(press('ü', 'KeyX', ctrl))).toBe('cut')
    expect(editCommandForKey(press('ç', 'KeyC', ctrl))).toBe('copy')
    expect(editCommandForKey(press('ý', 'KeyV', ctrl))).toBe('paste')
    expect(
      commandForKey(arrangeCommands(null), press('Ý', 'KeyV', { ...ctrl, shiftKey: true }))?.id
    ).toBe('align-centerY')
    // Northern Sámi: č where US has X, ŧ where it has Y; x and y need AltGr.
    layout({ KeyX: 'č', KeyY: 'ŧ', KeyZ: 'z' })
    expect(editCommandForKey(press('č', 'KeyX', ctrl))).toBe('cut')
    expect(historyCommandForKey(press('ŧ', 'KeyY', ctrl))).toBe('redo')
    // Azerbaijani: ç where US has the comma, which takes Shift there.
    layout({ Comma: 'ç', Slash: '.' })
    expect(fileCommandForKey(press('ç', 'Comma', ctrl))).toBe('preferences')
  })

  it('leave it alone where the layout read isn’t the one in use, and read it again', async () => {
    /** Lets every read that has answered finish. */
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))
    const answers: ((read: ReadonlyMap<string, string>) => void)[] = []
    const getLayoutMap = vi.fn(
      () => new Promise<ReadonlyMap<string, string>>((resolve) => answers.push(resolve))
    )
    const stop = watchKeyboardLayout({ getLayoutMap })
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    // US is read, then the keyboard switches to Turkmen without the browser saying so.
    answers[0](
      new Map([
        ['KeyX', 'x'],
        ['KeyC', 'c'],
        ['Comma', ',']
      ])
    )
    await settle()
    expect(matched(press('ü', 'KeyX', ctrl))).toEqual([])
    expect(matched(press('ü', 'KeyX', ctrl)), 'while the read is out').toEqual([])
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[1](
      new Map([
        ['KeyX', 'ü'],
        ['KeyC', 'ç'],
        ['Comma', ',']
      ])
    )
    await settle()
    expect(editCommandForKey(press('ü', 'KeyX', ctrl))).toBe('cut')
    expect(getLayoutMap).toHaveBeenCalledTimes(2)
    stop()
  })

  it('leave Turkish Q’s ö alone with an Azerbaijani layout read', () => {
    // Ö is on the Comma key, which types ç on Azerbaijani: Ctrl+ö doesn't open Preferences.
    layout({ Comma: 'ç', Slash: '.' })
    expect(matched(press('ö', 'Comma', ctrl))).toEqual([])
  })

  it('use the key’s place for non-Latin letters whatever the layout types', () => {
    layout({ KeyX: 'x', Comma: ',' })
    expect(editCommandForKey(press('ч', 'KeyX', ctrl))).toBe('cut')
    expect(fileCommandForKey(press('ת', 'Comma', ctrl))).toBe('preferences')
  })

  it('follow French AZERTY, where A, Q, Z, W and the comma move', () => {
    expect(editCommandForKey(press('a', 'KeyQ', ctrl))).toBe('selectAll')
    expect(matched(press('q', 'KeyA', ctrl))).toEqual([])
    expect(historyCommandForKey(press('z', 'KeyW', ctrl))).toBe('undo')
    expect(fileCommandForKey(press(',', 'KeyM', ctrl))).toBe('preferences')
  })
})

describe('the shortcuts on layouts that type marks', () => {
  const ctrl = { metaKey: false, ctrlKey: true }

  it('use the key’s place on Thai Kedmanee', () => {
    // Mai han-akat where US has Y, and mai ek where it has J.
    expect(historyCommandForKey(press('\u0e31', 'KeyY', ctrl))).toBe('redo')
    expect(isJoinKey(press('\u0e48', 'KeyJ', ctrl))).toBe(true)
  })

  it('use the key’s place on Hindi InScript', () => {
    // Vowel signs and anusvara where US has Z, X, S and A.
    expect(historyCommandForKey(press('\u0946', 'KeyZ', ctrl))).toBe('undo')
    expect(editCommandForKey(press('\u0902', 'KeyX', ctrl))).toBe('cut')
    expect(fileCommandForKey(press('\u0947', 'KeyS', ctrl))).toBe('save')
    expect(editCommandForKey(press('\u094b', 'KeyA', ctrl))).toBe('selectAll')
  })
})
