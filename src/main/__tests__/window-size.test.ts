import { describe, expect, it } from 'vitest'
import { MIN_PAGE_SIZE, atLeastMinimum, minimumWindowSize, pageToGrowTo } from '../window-size'

describe('the smallest page, and bounds saved smaller', () => {
  it('is 800 by 600', () => {
    expect(MIN_PAGE_SIZE).toEqual({ width: 800, height: 600 })
  })

  it('leaves a saved size that is large enough as it was, with its place', () => {
    const saved = { x: 40, y: 30, width: 1280, height: 800, isMaximized: false }
    expect(atLeastMinimum(saved)).toEqual(saved)
    const least = { x: 0, y: 0, width: 800, height: 600, isMaximized: true }
    expect(atLeastMinimum(least)).toEqual(least)
  })

  it('opens a window saved shorter than 600 at 600, and keeps its width and place', () => {
    expect(atLeastMinimum({ x: 12, y: 34, width: 1000, height: 320 })).toEqual({
      x: 12,
      y: 34,
      width: 1000,
      height: 600
    })
  })

  it('opens a window saved narrower than 800 at 800, and keeps its height', () => {
    expect(atLeastMinimum({ width: 500, height: 900 })).toEqual({ width: 800, height: 900 })
  })

  it('opens one saved smaller both ways at the minimum', () => {
    expect(atLeastMinimum({ width: 10, height: 10 })).toEqual(MIN_PAGE_SIZE)
    expect(atLeastMinimum({ width: -5, height: 0 })).toEqual(MIN_PAGE_SIZE)
  })

  it('gives the minimum for a size that is no number', () => {
    const broken = { width: Number.NaN, height: Number.POSITIVE_INFINITY }
    expect(atLeastMinimum(broken)).toEqual(MIN_PAGE_SIZE)
    const text = { width: '900', height: null } as unknown as { width: number; height: number }
    expect(atLeastMinimum(text)).toEqual(MIN_PAGE_SIZE)
  })
})

describe('the smallest window, for a page of 800 by 600', () => {
  it('is the page’s minimum with no frame', () => {
    expect(minimumWindowSize([1280, 800], [1280, 800])).toEqual(MIN_PAGE_SIZE)
  })

  it('adds the frame the platform draws: the window’s size less its page’s', () => {
    // A title bar.
    expect(minimumWindowSize([1280, 800], [1280, 772])).toEqual({ width: 800, height: 628 })
    // A title bar and borders.
    expect(minimumWindowSize([1296, 839], [1280, 800])).toEqual({ width: 816, height: 639 })
    // Whatever size the window is at.
    expect(minimumWindowSize([816, 639], [800, 600])).toEqual({ width: 816, height: 639 })
    expect(minimumWindowSize([500, 300], [484, 261])).toEqual({ width: 816, height: 639 })
  })

  it('adds nothing for a page reported larger than its window, or for sizes that are no numbers', () => {
    expect(minimumWindowSize([1280, 800], [1290, 810])).toEqual(MIN_PAGE_SIZE)
    expect(minimumWindowSize([Number.NaN, 800], [1280, Number.NaN])).toEqual(MIN_PAGE_SIZE)
    expect(minimumWindowSize([], [])).toEqual(MIN_PAGE_SIZE)
  })

  it('keeps the page at the minimum when the window is at the smallest this gives', () => {
    for (const frame of [
      [0, 0],
      [0, 28],
      [16, 39]
    ]) {
      const least = minimumWindowSize([1000 + frame[0], 700 + frame[1]], [1000, 700])
      const page = [least.width - frame[0], least.height - frame[1]]
      expect(page).toEqual([MIN_PAGE_SIZE.width, MIN_PAGE_SIZE.height])
      expect(pageToGrowTo(page), 'and such a page needs no growing').toBeNull()
    }
  })
})

describe('a page smaller than 800 by 600', () => {
  it('is left alone when it is large enough', () => {
    expect(pageToGrowTo([800, 600])).toBeNull()
    expect(pageToGrowTo([1280, 772])).toBeNull()
  })

  it('grows to the minimum the way it is short, and keeps the other', () => {
    // A window of 800 by 600 with a title bar of 28: the page is 28 short.
    expect(pageToGrowTo([800, 572])).toEqual({ width: 800, height: 600 })
    expect(pageToGrowTo([1100, 561])).toEqual({ width: 1100, height: 600 })
    expect(pageToGrowTo([784, 900])).toEqual({ width: 800, height: 900 })
    expect(pageToGrowTo([784, 561])).toEqual({ width: 800, height: 600 })
  })
})
