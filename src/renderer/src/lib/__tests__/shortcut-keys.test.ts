/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { editCommandForKey } from '@/hooks/useEditCommands'
import { isJoinKey } from '@/hooks/useJoinBins'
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
