import { describe, expect, it } from 'vitest'
import {
  MATCH_SCROLL_MARGIN_X,
  matchCssBounds,
  matchScrollTarget,
  rowPageLeft,
} from '../src/renderer/search-scroll'
import { coverRowSpacing, coverSpreadWidths } from '../src/renderer/spread'
import type { PageGeom } from '../src/renderer/annotations'

const isInsideHorizontal = (
  box: { left: number; width: number },
  pageLeft: number,
  scrollLeft: number,
  clientWidth: number,
) => {
  const left = pageLeft + box.left
  const right = left + box.width
  return left >= scrollLeft && right <= scrollLeft + clientWidth
}

const isInsideVertical = (
  box: { top: number; height: number },
  pageTop: number,
  scrollTop: number,
  clientHeight: number,
) => {
  const top = pageTop + box.top
  const bottom = top + box.height
  return top >= scrollTop && bottom <= scrollTop + clientHeight
}

describe('matchScrollTarget', () => {
  it('scrolls horizontally when a same-page match is off-screen to the right', () => {
    const page = { left: 24, top: 16 }
    const box = { left: 950, top: 200, width: 80, height: 20 }
    const viewport = {
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1448,
      scrollHeight: 2000,
    }

    const next = matchScrollTarget(box, page, viewport)
    expect(isInsideHorizontal(box, page.left, next.scrollLeft, viewport.clientWidth)).toBe(true)
    expect(next.scrollLeft).toBe(page.left + box.left + box.width + MATCH_SCROLL_MARGIN_X - 800)
    // Already vertically visible: do not jump vertically
    expect(next.scrollTop).toBe(viewport.scrollTop)
  })

  it('scrolls horizontally when a same-page match is off-screen to the left', () => {
    const page = { left: 24, top: 16 }
    const box = { left: 120, top: 250, width: 70, height: 20 }
    const viewport = {
      scrollLeft: 500,
      scrollTop: 100,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1448,
      scrollHeight: 2000,
    }

    const next = matchScrollTarget(box, page, viewport)
    expect(isInsideHorizontal(box, page.left, next.scrollLeft, viewport.clientWidth)).toBe(true)
    expect(next.scrollLeft).toBe(page.left + box.left - MATCH_SCROLL_MARGIN_X)
    expect(next.scrollTop).toBe(viewport.scrollTop)
  })

  it('scrolls horizontally when a match is partially clipped at either edge', () => {
    const page = { left: 24, top: 16 }
    const viewport = {
      scrollLeft: 100,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1448,
      scrollHeight: 2000,
    }

    const clippedRight = { left: 850, top: 100, width: 90, height: 20 }
    const nextRight = matchScrollTarget(clippedRight, page, viewport)
    expect(
      isInsideHorizontal(clippedRight, page.left, nextRight.scrollLeft, viewport.clientWidth),
    ).toBe(true)

    const clippedLeft = { left: 50, top: 100, width: 90, height: 20 }
    const nextLeft = matchScrollTarget(clippedLeft, page, viewport)
    expect(
      isInsideHorizontal(clippedLeft, page.left, nextLeft.scrollLeft, viewport.clientWidth),
    ).toBe(true)
  })

  it('does not move either axis when the match is already completely visible', () => {
    const page = { left: 24, top: 16 }
    const box = { left: 300, top: 260, width: 100, height: 20 }
    const viewport = {
      scrollLeft: 100,
      scrollTop: 150,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1448,
      scrollHeight: 2000,
    }

    const next = matchScrollTarget(box, page, viewport)
    expect(next).toEqual({ scrollLeft: 100, scrollTop: 150 })
  })

  it('positions vertical scroll at ~35% from top when vertically outside viewport', () => {
    const page = { left: 24, top: 1000 }
    const box = { left: 200, top: 300, width: 80, height: 20 }
    const viewport = {
      scrollLeft: 100,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1448,
      scrollHeight: 3000,
    }

    const next = matchScrollTarget(box, page, viewport)
    expect(next.scrollTop).toBe(1000 + 300 - 600 * 0.35)
    // Horizontally already inside [100, 900]: preserve user's horizontal pan
    expect(next.scrollLeft).toBe(100)
  })

  it('scrolls both axes when a match is outside both horizontally and vertically', () => {
    const page = { left: 24, top: 1200 }
    const box = { left: 1000, top: 400, width: 120, height: 24 }
    const viewport = {
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1448,
      scrollHeight: 3000,
    }

    const next = matchScrollTarget(box, page, viewport)
    expect(isInsideHorizontal(box, page.left, next.scrollLeft, viewport.clientWidth)).toBe(true)
    expect(isInsideVertical(box, page.top, next.scrollTop, viewport.clientHeight)).toBe(true)
    expect(next.scrollTop).toBe(1200 + 400 - 600 * 0.35)
  })

  it('centers horizontally when the match is wider than the viewport', () => {
    const page = { left: 24, top: 16 }
    const box = { left: 200, top: 100, width: 1000, height: 20 }
    const viewport = {
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1600,
      scrollHeight: 2000,
    }

    const next = matchScrollTarget(box, page, viewport)
    // Match center = 24 + 200 + 500 = 724; viewport center = scrollLeft + 400 => scrollLeft = 324
    expect(next.scrollLeft).toBe(324)
    expect(next.scrollTop).toBe(0)
  })

  it('caps horizontal margin so a wide-but-fitting match stays fully inside viewport', () => {
    const page = { left: 24, top: 16 }
    const box = { left: 300, top: 100, width: 790, height: 20 }
    const viewport = {
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1600,
      scrollHeight: 2000,
    }

    const next = matchScrollTarget(box, page, viewport)
    expect(isInsideHorizontal(box, page.left, next.scrollLeft, viewport.clientWidth)).toBe(true)
    expect(next.scrollLeft).toBe(24 + 300 - 5)
  })

  it('clamps scroll coordinates to [0, maxScroll]', () => {
    const page = { left: 24, top: 16 }
    const nearLeft = { left: 0, top: 5, width: 60, height: 16 }
    const leftRes = matchScrollTarget(nearLeft, page, {
      scrollLeft: 300,
      scrollTop: 400,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1400,
      scrollHeight: 1500,
    })
    expect(leftRes.scrollLeft).toBe(0)
    expect(leftRes.scrollTop).toBe(0)

    const nearRight = { left: 1300, top: 1450, width: 76, height: 16 }
    const rightRes = matchScrollTarget(nearRight, page, {
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1400,
      scrollHeight: 1500,
    })
    expect(rightRes.scrollLeft).toBe(600)
    expect(rightRes.scrollTop).toBe(900)
  })

  it('keeps a centered narrow page stationary when the match is within the viewport', () => {
    const pageLeft = rowPageLeft({
      rowWidths: [500],
      colIdx: 0,
      gap: 16,
      scrollPad: 24,
      clientWidth: 800,
    })
    expect(pageLeft).toBe(150)

    const next = matchScrollTarget(
      { left: 400, top: 100, width: 80, height: 16 },
      { left: pageLeft, top: 16 },
      {
        scrollLeft: 0,
        scrollTop: 0,
        clientWidth: 800,
        clientHeight: 600,
        scrollWidth: 800,
        scrollHeight: 1200,
      },
    )
    expect(next).toEqual({ scrollLeft: 0, scrollTop: 0 })
  })
})

describe('rowPageLeft', () => {
  it('centers narrow rows and left-anchors overflowing rows with scrollPad', () => {
    expect(
      rowPageLeft({ rowWidths: [500], colIdx: 0, gap: 16, scrollPad: 24, clientWidth: 800 }),
    ).toBe(150)
    expect(
      rowPageLeft({ rowWidths: [1200], colIdx: 0, gap: 16, scrollPad: 24, clientWidth: 800 }),
    ).toBe(24)
  })

  it('places the second page of a two-page spread after page 1 and the gap', () => {
    const left0 = rowPageLeft({
      rowWidths: [600, 600],
      colIdx: 0,
      gap: 16,
      scrollPad: 24,
      clientWidth: 800,
    })
    const left1 = rowPageLeft({
      rowWidths: [600, 600],
      colIdx: 1,
      gap: 16,
      scrollPad: 24,
      clientWidth: 800,
    })
    expect(left0).toBe(24)
    expect(left1).toBe(24 + 600 + 16)
  })

  it('accounts for cover spread spacing and trailing extra width (bilingual/notes)', () => {
    const slots = coverSpreadWidths([[0], [1, 2]], () => 500)
    const coverSpacing = coverRowSpacing([500], 0, slots, 16)
    expect(coverSpacing).toEqual([516, 0])

    const coverLeft = rowPageLeft({
      rowWidths: [500],
      colIdx: 0,
      coverSpacing,
      gap: 16,
      scrollPad: 24,
      clientWidth: 800,
    })
    expect(coverLeft).toBe(24 + 516)

    // With trailing 316px note margin, totalRowW = 500 + 316 = 816 > innerW (752) -> left-anchored
    expect(
      rowPageLeft({
        rowWidths: [500],
        colIdx: 0,
        gap: 16,
        extraWidth: 316,
        scrollPad: 24,
        clientWidth: 800,
      }),
    ).toBe(24)
  })
})

describe('matchCssBounds', () => {
  it('unions multiple rects spanning text items and respects page rotation', () => {
    const upright: PageGeom = { pw: 600, ph: 800, rot: 0 }
    const box = matchCssBounds(
      upright,
      [
        [50, 700, 100, 712],
        [100, 700, 160, 712],
      ],
      2,
    )
    expect(box).toEqual({
      left: 100,
      top: (800 - 712) * 2,
      width: 220,
      height: 24,
    })

    // 90-degree clockwise rotation maps PDF (x, y) -> display (y, x)
    const rotated90: PageGeom = { pw: 600, ph: 800, rot: 90 }
    const rotBox = matchCssBounds(rotated90, [[100, 700, 150, 712]], 2)
    expect(rotBox).toEqual({
      left: 1400,
      top: 200,
      width: 24,
      height: 100,
    })

    // Reveal the rotated match on the far right of the zoomed landscape page
    const pageLeft = rowPageLeft({
      rowWidths: [1600],
      colIdx: 0,
      gap: 16,
      scrollPad: 24,
      clientWidth: 800,
    })
    const scroll = matchScrollTarget(
      rotBox,
      { left: pageLeft, top: 16 },
      {
        scrollLeft: 0,
        scrollTop: 0,
        clientWidth: 800,
        clientHeight: 600,
        scrollWidth: 1648,
        scrollHeight: 1232,
      },
    )
    expect(isInsideHorizontal(rotBox, pageLeft, scroll.scrollLeft, 800)).toBe(true)
    expect(scroll.scrollTop).toBe(0)
  })

  it('centers vertically when a tall match fits the viewport height but would clip at 35%', () => {
    const page = { left: 24, top: 16 }
    const tall = { left: 100, top: 900, width: 80, height: 480 }
    const viewport = {
      scrollLeft: 0,
      scrollTop: 0,
      clientWidth: 800,
      clientHeight: 600,
      scrollWidth: 1400,
      scrollHeight: 2000,
    }
    const next = matchScrollTarget(tall, page, viewport)
    expect(isInsideVertical(tall, page.top, next.scrollTop, viewport.clientHeight)).toBe(true)
  })

  it('scrolls horizontally onto the right-hand page of a zoomed two-page spread', () => {
    const rightPageLeft = rowPageLeft({
      rowWidths: [600, 600],
      colIdx: 1,
      gap: 16,
      scrollPad: 24,
      clientWidth: 800,
    })
    const box = { left: 300, top: 200, width: 90, height: 18 }
    const next = matchScrollTarget(
      box,
      { left: rightPageLeft, top: 16 },
      {
        scrollLeft: 0,
        scrollTop: 0,
        clientWidth: 800,
        clientHeight: 600,
        scrollWidth: 24 + 600 + 16 + 600 + 24,
        scrollHeight: 1000,
      },
    )
    expect(isInsideHorizontal(box, rightPageLeft, next.scrollLeft, 800)).toBe(true)
    expect(next.scrollTop).toBe(0)
  })

  it('handles empty rect lists safely', () => {
    const geom: PageGeom = { pw: 600, ph: 800, rot: 0 }
    expect(matchCssBounds(geom, [], 1.5)).toEqual({ left: 0, top: 0, width: 0, height: 0 })
  })
})
