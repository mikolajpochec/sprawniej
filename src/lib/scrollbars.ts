/** Geometry of our own scrollbars (src/components/Scrollbars.tsx), kept pure so it can be tested. */

export const MIN_THUMB = 28

export interface Thumb {
  /** offset of the thumb from the start of the track, px */
  offset: number
  /** length of the thumb, px */
  length: number
}

/**
 * Where the thumb sits on a track of `track` px for content `content` px long seen through a window `view` px long,
 * scrolled by `scroll`. Null when there is nothing to scroll.
 */
export function thumbOf(track: number, view: number, content: number, scroll: number): Thumb | null {
  const max = content - view
  if (max < 1 || track <= 0) return null
  const length = Math.min(track, Math.max(MIN_THUMB, (track * view) / content))
  const ratio = Math.min(1, Math.max(0, scroll / max))
  return { offset: (track - length) * ratio, length }
}

/** How far the content moves for each px the thumb is dragged. */
export function scrollPerPixel(track: number, view: number, content: number): number {
  const thumb = thumbOf(track, view, content, 0)
  if (!thumb || track - thumb.length <= 0) return 0
  return (content - view) / (track - thumb.length)
}
