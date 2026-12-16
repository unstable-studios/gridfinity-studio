/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest'
import { editCommandForKey } from '@/hooks/useEditCommands'
import { isJoinKey } from '@/hooks/useJoinBins'
import { historyCommandForKey } from '@/layout-engine/useEngineUndoRedo'
import { fileCommandForKey } from '../file-keys'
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
