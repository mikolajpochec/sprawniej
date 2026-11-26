import { describe, expect, test } from 'bun:test'
import { MIN_THUMB, scrollPerPixel, thumbOf } from '@/lib/scrollbars'

describe('scrollbar thumb', () => {
  test('nothing to scroll, no thumb', () => {
    expect(thumbOf(100, 100, 100, 0)).toBeNull()
  })
  test('thumb length follows the visible share', () => {
    expect(thumbOf(100, 100, 400, 0)).toEqual({ offset: 0, length: 25 + 3 })
    expect(thumbOf(200, 100, 200, 0)?.length).toBe(100)
  })
  test('thumb never shorter than the minimum', () => {
    expect(thumbOf(100, 100, 100_000, 0)?.length).toBe(MIN_THUMB)
  })
  test('thumb reaches the end when scrolled to the bottom', () => {
    const t = thumbOf(200, 100, 200, 100)!
    expect(t.offset + t.length).toBe(200)
    expect(thumbOf(200, 100, 200, 500)!.offset).toBe(100)
  })
  test('dragging the thumb across the track scrolls the whole way', () => {
    const t = thumbOf(200, 100, 400, 0)!
    expect(scrollPerPixel(200, 100, 400) * (200 - t.length)).toBeCloseTo(300)
  })
})
