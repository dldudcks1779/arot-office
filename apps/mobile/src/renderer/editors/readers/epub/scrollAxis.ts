/**
 * Which way a scrolled chapter is read, and every measure along that way: how far it is
 * scrolled, where a block starts, its ends, the block being read. Horizontal text runs down;
 * vertical text runs sideways and scrolls sideways. The numbers for horizontal text are those
 * of the PC reader (`frame-dom.ts`: frameEdges, topBlockId).
 */
import { BLOCK_ATTR } from './chapterView'

export type ScrollAxis = 'down' | 'leftwards' | 'rightwards'

export function scrollAxisOf(writingMode: string): ScrollAxis {
  if (!/^(?:vertical|sideways)-/.test(writingMode)) return 'down'
  return writingMode.endsWith('-rl') ? 'leftwards' : 'rightwards'
}

/** The way the chapter in a frame is read: what its body says, as the pages of the paged mode. */
export function chapterAxis(doc: Document): ScrollAxis {
  const style = doc.body ? doc.defaultView?.getComputedStyle(doc.body) : null
  return scrollAxisOf(style?.writingMode ?? '')
}

export function chapterScroller(doc: Document): Element {
  return doc.scrollingElement ?? doc.documentElement
}

type Scroller = Pick<
  Element,
  'scrollTop' | 'scrollLeft' | 'scrollHeight' | 'scrollWidth' | 'clientHeight' | 'clientWidth'
>

export function scrollOffset(el: Scroller, axis: ScrollAxis): number {
  if (axis === 'down') return el.scrollTop
  // text that runs on to the left scrolls below zero
  return axis === 'leftwards' ? -el.scrollLeft : el.scrollLeft
}

export function setScrollOffset(el: Scroller, axis: ScrollAxis, offset: number): void {
  if (axis === 'down') el.scrollTop = offset
  else el.scrollLeft = axis === 'leftwards' ? -offset : offset
}

export function scrollViewSize(el: Scroller, axis: ScrollAxis): number {
  return axis === 'down' ? el.clientHeight : el.clientWidth
}

/** The whole length of the chapter. */
export function scrollLength(el: Scroller, axis: ScrollAxis): number {
  return axis === 'down' ? el.scrollHeight : el.scrollWidth
}

/** How far the chapter is read, leaving out `room` px kept free at its end. */
export function scrollProgress(
  el: Scroller,
  axis: ScrollAxis,
  room: number,
): { offset: number; max: number } {
  return {
    offset: scrollOffset(el, axis),
    max: Math.max(0, scrollLength(el, axis) - scrollViewSize(el, axis) - room),
  }
}

/** The really last and first place, with the room at the end: text under the row comes out first. */
export function scrollEdges(el: Scroller, axis: ScrollAxis): { atStart: boolean; atEnd: boolean } {
  const offset = scrollOffset(el, axis)
  return {
    atStart: offset <= 1,
    atEnd: offset + scrollViewSize(el, axis) >= scrollLength(el, axis) - 2,
  }
}

type Box = Pick<DOMRect, 'left' | 'right' | 'top'>

/** Where a box starts, from the side of the view the text starts on. */
export function boxStart(box: Box, el: Scroller, axis: ScrollAxis): number {
  if (axis === 'down') return box.top
  return axis === 'leftwards' ? el.clientWidth - box.right : box.left
}

function boxEnd(box: Box & { bottom: number }, el: Scroller, axis: ScrollAxis): number {
  if (axis === 'down') return box.bottom
  return axis === 'leftwards' ? el.clientWidth - box.left : box.right
}

/** The first block at least partly on screen: where the reader is. */
export function scrolledBlockId(doc: Document, axis: ScrollAxis): string | null {
  const el = chapterScroller(doc)
  let last: string | null = null
  for (const block of Array.from(doc.querySelectorAll(`[${BLOCK_ATTR}]`))) {
    last = block.getAttribute(BLOCK_ATTR)
    if (boxEnd(block.getBoundingClientRect(), el, axis) > 1) return last
  }
  return last
}

/** A finger's or wheel's move: how far it pushes the chapter on, and how far across the text. */
export function pushAlong(
  move: { dx: number; dy: number },
  axis: ScrollAxis,
): { on: number; across: number } {
  if (axis === 'down') return { on: -move.dy, across: move.dx }
  return { on: axis === 'leftwards' ? move.dx : -move.dx, across: move.dy }
}

const ROOM = 'data-ieum-scroll-end'
const ROOM_STYLE = `${ROOM}-style`

/**
 * Keeps `px` free at the end of a scrolled chapter; 0 takes it away. An element of its own
 * beside the body of the frame's copy, on screens only: the book's markup, its ::after boxes,
 * the block map and the search (both read the body) and the chapter's PDF do not have it.
 */
export function setEndRoom(doc: Document, axis: ScrollAxis, px: number, fontScale: number): void {
  let room = doc.querySelector<HTMLElement>(`[${ROOM}]`)
  if (px <= 0) {
    room?.remove()
    doc.querySelector(`[${ROOM_STYLE}]`)?.remove()
    return
  }
  if (!room) {
    const style = doc.createElement('style')
    style.setAttribute(ROOM_STYLE, '')
    style.textContent =
      `[${ROOM}] { display: none !important; }\n` +
      `@media screen { [${ROOM}] { display: block !important; float: none !important; clear: both !important; } }`
    doc.head.appendChild(style)
    room = doc.createElement('div')
    room.setAttribute(ROOM, '')
    room.setAttribute('aria-hidden', 'true')
    doc.documentElement.appendChild(room)
  }
  const { body } = doc
  // a book may give its body a fixed height: the text runs on past it, and the room comes after
  const past =
    axis === 'down' ? body.scrollHeight - body.offsetHeight : body.scrollWidth - body.offsetWidth
  room.style.writingMode =
    axis === 'down' ? 'horizontal-tb' : axis === 'leftwards' ? 'vertical-rl' : 'vertical-lr'
  room.style.marginBlockStart = `${Math.max(0, past)}px`
  // the scroll mode zooms the root by the text size, which must not grow the room
  room.style.blockSize = `${Math.round((px / fontScale) * 100) / 100}px`
}
