import { useEffect } from 'react'
import { scrollPerPixel, thumbOf } from '@/lib/scrollbars'

/**
 * Our own scrollbars, for every scrolling box in the app (native ones are hidden in index.css).
 *
 * One overlay for the whole page instead of a wrapper per list: it follows whichever box was last scrolled, or the
 * one whose edge the pointer is near, and draws a thin thumb over its edge. The thumb fades out a moment after
 * scrolling stops, can be dragged, and leaves layout alone (it floats above the content).
 */

const EDGE = 14 // px from a box's edge where hovering shows its bar
const HIDE_AFTER = 900 // ms after the last scroll
const INSET = 2 // px between the thumb and the box's edge / ends

type Axis = 'y' | 'x'

interface Bar {
  axis: Axis
  clip: HTMLDivElement
  thumb: HTMLDivElement
  target: Element | null
  hovered: boolean
  dragging: boolean
  shownUntil: number
}

function rootOf(el: Element): boolean {
  return el === document.scrollingElement || el === document.body
}

function scrolls(el: Element, axis: Axis): boolean {
  const view = axis === 'y' ? el.clientHeight : el.clientWidth
  const content = axis === 'y' ? el.scrollHeight : el.scrollWidth
  if (content - view < 1) return false
  if (rootOf(el)) return true
  const overflow = getComputedStyle(el)[axis === 'y' ? 'overflowY' : 'overflowX']
  return overflow === 'auto' || overflow === 'scroll'
}

/** The box's inner rect (inside borders), as seen in the viewport, and the part of it not clipped by ancestors. */
function boxOf(el: Element) {
  if (rootOf(el)) {
    const r = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    return { inner: r, visible: r }
  }
  const rect = el.getBoundingClientRect()
  const left = rect.left + el.clientLeft
  const top = rect.top + el.clientTop
  const inner = { left, top, right: left + el.clientWidth, bottom: top + el.clientHeight }
  const visible = { ...inner }
  for (let p = el.parentElement; p && !rootOf(p); p = p.parentElement) {
    const style = getComputedStyle(p)
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
    const r = p.getBoundingClientRect()
    visible.left = Math.max(visible.left, r.left)
    visible.top = Math.max(visible.top, r.top)
    visible.right = Math.min(visible.right, r.right)
    visible.bottom = Math.min(visible.bottom, r.bottom)
  }
  visible.left = Math.max(visible.left, 0)
  visible.top = Math.max(visible.top, 0)
  visible.right = Math.min(visible.right, innerWidth)
  visible.bottom = Math.min(visible.bottom, innerHeight)
  return { inner, visible }
}

function makeBar(axis: Axis, layer: HTMLElement): Bar {
  const clip = document.createElement('div')
  clip.className = 'sprawniej-scrollbar'
  clip.dataset.axis = axis
  const thumb = document.createElement('div')
  thumb.className = 'sprawniej-scrollbar-thumb'
  clip.append(thumb)
  layer.append(clip)
  return { axis, clip, thumb, target: null, hovered: false, dragging: false, shownUntil: 0 }
}

/** Places the bar over its target; false when there is nothing to show. */
function place(bar: Bar): boolean {
  const el = bar.target
  if (!el || !el.isConnected || !scrolls(el, bar.axis)) return false
  const { inner, visible } = boxOf(el)
  if (visible.right <= visible.left || visible.bottom <= visible.top) return false
  const y = bar.axis === 'y'
  const both = scrolls(el, y ? 'x' : 'y') // leave the corner free when both bars can show
  const thick = bar.hovered || bar.dragging ? 9 : 6
  const start = (y ? inner.top : inner.left) + INSET
  const track = (y ? inner.bottom - inner.top : inner.right - inner.left) - 2 * INSET - (both ? 10 : 0)
  const view = y ? el.clientHeight : el.clientWidth
  const content = y ? el.scrollHeight : el.scrollWidth
  const scroll = rootOf(el) ? (y ? scrollY : scrollX) : y ? el.scrollTop : el.scrollLeft
  const thumb = thumbOf(track, view, content, scroll)
  if (!thumb) return false

  Object.assign(bar.clip.style, {
    left: `${visible.left}px`,
    top: `${visible.top}px`,
    width: `${visible.right - visible.left}px`,
    height: `${visible.bottom - visible.top}px`,
  })
  const pos = start + thumb.offset
  const cross = (y ? inner.right : inner.bottom) - INSET - thick
  Object.assign(bar.thumb.style, y
    ? { left: `${cross - visible.left}px`, top: `${pos - visible.top}px`, width: `${thick}px`, height: `${thumb.length}px` }
    : { left: `${pos - visible.left}px`, top: `${cross - visible.top}px`, width: `${thumb.length}px`, height: `${thick}px` })
  return true
}

/** The nearest box around `from` that scrolls along `axis` and whose edge the pointer is on. */
function edgeBoxAt(from: Element | null, axis: Axis, x: number, y: number): Element | null {
  for (let el = from; el; el = el.parentElement) {
    if (!scrolls(el, axis)) continue
    const { inner } = boxOf(el)
    const near = axis === 'y'
      ? x >= inner.right - EDGE && x <= inner.right && y >= inner.top && y <= inner.bottom
      : y >= inner.bottom - EDGE && y <= inner.bottom && x >= inner.left && x <= inner.right
    if (near) return el
  }
  const root = document.scrollingElement
  if (root && scrolls(root, axis) && (axis === 'y' ? x >= innerWidth - EDGE : y >= innerHeight - EDGE)) return root
  return null
}

export function Scrollbars() {
  useEffect(() => {
    const layer = document.createElement('div')
    layer.className = 'sprawniej-scrollbars'
    layer.setAttribute('aria-hidden', 'true')
    document.body.append(layer)
    const bars = [makeBar('y', layer), makeBar('x', layer)]
    let frame = 0

    const tick = () => {
      frame = 0
      const now = performance.now()
      let again = false
      for (const bar of bars) {
        const wanted = bar.dragging || bar.hovered || now < bar.shownUntil
        const shown = wanted && place(bar)
        bar.clip.dataset.state = shown ? 'shown' : 'hidden'
        bar.clip.dataset.active = String(bar.hovered || bar.dragging)
        if (shown) again = true
        else if (!wanted) bar.hovered = false
      }
      if (again) frame = requestAnimationFrame(tick)
    }
    const wake = () => { if (!frame) frame = requestAnimationFrame(tick) }

    const onScroll = (e: Event) => {
      const el = e.target instanceof Element ? e.target : document.scrollingElement
      if (!el) return
      for (const bar of bars) {
        if (!scrolls(el, bar.axis)) continue
        if (bar.target !== el) { if (bar.dragging) continue; bar.target = el; bar.hovered = false }
        bar.shownUntil = performance.now() + HIDE_AFTER
      }
      wake()
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const under = e.target instanceof Element ? e.target : null
      for (const bar of bars) {
        if (bar.dragging) continue
        const onThumb = under === bar.thumb
        const box = onThumb ? bar.target : edgeBoxAt(under, bar.axis, e.clientX, e.clientY)
        if (box) {
          bar.target = box
          bar.hovered = true
          bar.shownUntil = performance.now() + HIDE_AFTER
          wake()
        } else if (bar.hovered) {
          bar.hovered = false
          bar.shownUntil = performance.now() + HIDE_AFTER / 2
          wake()
        }
      }
    }

    // dragging a thumb; stopping propagation keeps open dialogs and menus from treating it as a click outside
    const drags = bars.map((bar) => {
      const down = (e: PointerEvent) => {
        const el = bar.target
        if (!el || e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        const y = bar.axis === 'y'
        const { inner } = boxOf(el)
        const both = scrolls(el, y ? 'x' : 'y')
        const track = (y ? inner.bottom - inner.top : inner.right - inner.left) - 2 * INSET - (both ? 10 : 0)
        const rate = scrollPerPixel(track, y ? el.clientHeight : el.clientWidth, y ? el.scrollHeight : el.scrollWidth)
        const from = y ? e.clientY : e.clientX
        const start = rootOf(el) ? (y ? scrollY : scrollX) : y ? el.scrollTop : el.scrollLeft
        bar.dragging = true
        bar.thumb.setPointerCapture(e.pointerId)
        const move = (ev: PointerEvent) => {
          const to = start + ((y ? ev.clientY : ev.clientX) - from) * rate
          if (rootOf(el)) scrollTo(y ? { top: to } : { left: to })
          else if (y) el.scrollTop = to
          else el.scrollLeft = to
        }
        const up = () => {
          bar.dragging = false
          bar.shownUntil = performance.now() + HIDE_AFTER
          bar.thumb.removeEventListener('pointermove', move)
          bar.thumb.removeEventListener('pointerup', up)
          bar.thumb.removeEventListener('pointercancel', up)
          wake()
        }
        bar.thumb.addEventListener('pointermove', move)
        bar.thumb.addEventListener('pointerup', up)
        bar.thumb.addEventListener('pointercancel', up)
        wake()
      }
      const swallow = (e: Event) => e.stopPropagation()
      bar.thumb.addEventListener('pointerdown', down)
      bar.thumb.addEventListener('mousedown', swallow)
      bar.thumb.addEventListener('click', swallow)
      return () => {
        bar.thumb.removeEventListener('pointerdown', down)
        bar.thumb.removeEventListener('mousedown', swallow)
        bar.thumb.removeEventListener('click', swallow)
      }
    })

    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    document.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true })
      document.removeEventListener('pointermove', onMove)
      drags.forEach((undo) => undo())
      cancelAnimationFrame(frame)
      layer.remove()
    }
  }, [])
  return null
}
