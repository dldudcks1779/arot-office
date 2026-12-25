import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { PdfThumb } from '../src/renderer/PdfThumb'
import {
  MAX_THUMB_RENDER_PIXELS,
  SIDEBAR_MAIN_MIN,
  SIDEBAR_W_DEFAULT,
  SIDEBAR_W_KEY,
  SIDEBAR_W_MIN,
  clampSidebarW,
  loadSidebarW,
  sidebarMaxW,
} from '../src/renderer/view-config'

const memoryStorage = (initial?: Record<string, string>) => {
  const mem = new Map(Object.entries(initial ?? {}))
  return {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
  }
}

describe('sidebar width clamping and persistence', () => {
  it('allows widening well past the old 320px cap on standard and wide windows', () => {
    expect(sidebarMaxW(1440)).toBe(864)
    expect(clampSidebarW(520, 1440)).toBe(520)
    expect(clampSidebarW(900, 1440)).toBe(864)
    expect(clampSidebarW(1200, 1920)).toBe(1152)
  })

  it('reserves at least SIDEBAR_MAIN_MIN for the document pane on narrower windows', () => {
    // At 700px wide: 60% = 420, but 700 - 320 = 380 keeps the main pane >= 320px
    expect(sidebarMaxW(700)).toBe(700 - SIDEBAR_MAIN_MIN)
    expect(clampSidebarW(420, 700)).toBe(380)
  })

  it('never drops below SIDEBAR_W_MIN even in a very narrow viewport', () => {
    expect(sidebarMaxW(360)).toBe(SIDEBAR_W_MIN)
    expect(clampSidebarW(80, 1440)).toBe(SIDEBAR_W_MIN)
    expect(clampSidebarW(200, 360)).toBe(SIDEBAR_W_MIN)
  })

  it('restores a saved wide sidebar width and clamps it to the current viewport', () => {
    const storage = memoryStorage({ [SIDEBAR_W_KEY]: '560' })
    expect(loadSidebarW(storage, 1440)).toBe(560)
    expect(loadSidebarW(storage, 800)).toBe(480)
  })

  it('falls back to SIDEBAR_W_DEFAULT for missing, invalid or unreadable storage', () => {
    expect(loadSidebarW(memoryStorage(), 1440)).toBe(SIDEBAR_W_DEFAULT)
    expect(loadSidebarW(memoryStorage({ [SIDEBAR_W_KEY]: 'abc' }), 1440)).toBe(SIDEBAR_W_DEFAULT)
    expect(loadSidebarW(memoryStorage({ [SIDEBAR_W_KEY]: '-10' }), 1440)).toBe(SIDEBAR_W_DEFAULT)
    const broken = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
    }
    expect(loadSidebarW(broken, 1440)).toBe(SIDEBAR_W_DEFAULT)
  })
})

describe('PdfThumb HiDPI rasterization at wide widths', () => {
  let root: Root | null = null
  let container: HTMLDivElement | null = null

  beforeAll(() => {
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  })

  afterEach(async () => {
    if (root) await act(async () => root?.unmount())
    container?.remove()
    root = null
    container = null
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 })
  })

  function makePageDoc(pageW: number, pageH: number) {
    const page = {
      rotate: 0,
      getViewport: vi.fn(({ scale, rotation }: { scale: number; rotation: number }) => ({
        width: pageW * scale,
        height: pageH * scale,
        rotation,
      })),
      render: vi.fn(() => ({
        promise: Promise.resolve(),
        cancel: vi.fn(),
      })),
    }
    const doc = {
      getPage: vi.fn(async () => page),
    } as unknown as PDFDocumentProxy
    return { doc, page }
  }

  it('renders a widened thumbnail sharply at 2x devicePixelRatio', async () => {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    const { doc, page } = makePageDoc(600, 800)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () => {
      root!.render(
        createElement(PdfThumb, {
          doc,
          pageNo: 1,
          rotationDelta: 0,
          visible: true,
          rasterW: 540,
        }),
      )
      await Promise.resolve()
    })

    const canvas = container.querySelector('canvas')!
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1440)
    expect(page.render).toHaveBeenCalledWith(
      expect.objectContaining({ transform: [2, 0, 0, 2, 0, 0] }),
    )
  })

  it('caps bitmap pixels to MAX_THUMB_RENDER_PIXELS on extreme aspect-ratio pages', async () => {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    // 1:10 tall banner page at 900px CSS width would be 1800 x 18000 = 32.4M px uncapped
    const { doc } = makePageDoc(100, 1000)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () => {
      root!.render(
        createElement(PdfThumb, {
          doc,
          pageNo: 1,
          rotationDelta: 0,
          visible: true,
          rasterW: 900,
        }),
      )
      await Promise.resolve()
    })

    const canvas = container.querySelector('canvas')!
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(MAX_THUMB_RENDER_PIXELS)
    expect(canvas.width).toBeGreaterThan(0)
  })
})
