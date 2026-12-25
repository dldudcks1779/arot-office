/**
 * Helpers for driving the HTML preview frame from E2E tests.
 *
 * The preview may be CSS-zoomed (or drawn at a fixed deck canvas scaled to fit),
 * so a locator's `boundingBox()` and `click({ position })` are unreliable: the
 * position is in the frame's own CSS px while the click is in host px. Read the
 * element rect and the frame viewport inside the frame, scale by the iframe's
 * host width, and click with the host mouse.
 */
import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test'

export interface FrameBox {
  /** the live preview iframe's rect in host (editor page) coordinates */
  frame: { left: number; top: number; width: number; height: number }
  /** the element's rect in the frame document's own coordinates */
  box: { left: number; top: number; width: number; height: number }
  /** the frame document's viewport size */
  innerWidth: number
  innerHeight: number
  /** host CSS px per frame CSS px */
  scale: number
}

export interface FramePoint {
  x: number
  y: number
}

/** measure an element inside the live preview frame and the frame's host rect */
export async function frameBox(page: Page, locator: Locator): Promise<FrameBox> {
  const inside = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    }
  })
  const frame = await page.locator('iframe.preview-frame').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, width: r.width, height: r.height }
  })
  return {
    frame,
    box: { left: inside.left, top: inside.top, width: inside.width, height: inside.height },
    innerWidth: inside.innerWidth,
    innerHeight: inside.innerHeight,
    scale: frame.width / inside.innerWidth,
  }
}

/** the host-page point for a frame-space point inside an element (default: its centre) */
export async function framePoint(
  page: Page,
  locator: Locator,
  position?: { x: number; y: number },
): Promise<FramePoint> {
  const { frame, box, scale } = await frameBox(page, locator)
  const x = box.left + (position ? position.x : box.width / 2)
  const y = box.top + (position ? position.y : box.height / 2)
  return { x: frame.left + x * scale, y: frame.top + y * scale }
}

/** click an element inside the live preview frame through the host mouse */
export async function clickInFrame(
  page: Page,
  locator: Locator,
  position?: { x: number; y: number },
  options?: { button?: 'left' | 'right' | 'middle'; clickCount?: number },
): Promise<void> {
  const point = await framePoint(page, locator, position)
  await page.mouse.click(point.x, point.y, options)
}

/** stamp the preview document before an edit so the test can wait for the reload it causes */
export async function markPreviewDocument(frame: FrameLocator): Promise<void> {
  await frame.locator('html').evaluate((el) => el.setAttribute('data-e2e-old', '1'))
}

/** wait until the preview frame holds a fresh document whose inspector is ready */
export async function waitForPreviewReload(frame: FrameLocator): Promise<void> {
  await expect
    .poll(async () => {
      try {
        return await frame
          .locator('html')
          .evaluate(
            (el) =>
              !el.hasAttribute('data-e2e-old') && !!document.querySelector('[data-gx-inspector]'),
          )
      } catch {
        return false
      }
    })
    .toBe(true)
}
