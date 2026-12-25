import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { PageGrid } from '../src/renderer/PageGrid'
import {
  PAGE_GRID_GAP,
  PAGE_GRID_ITEM_PAD,
  PAGE_GRID_PAD_X,
  PAGE_GRID_SIZE_DEFAULT,
  PAGE_GRID_SIZE_KEY,
  PAGE_GRID_SIZE_MAX,
  PAGE_GRID_SIZE_MIN,
  PAGE_GRID_SIZE_STEP,
  clampPageGridSize,
  loadPageGridSize,
  pageGridBoxWidth,
  pageGridColumns,
  pageGridContentWidth,
  pageGridDropSide,
  pageGridNextIndex,
  pageGridTrackWidth,
  savePageGridSize,
  stepPageGridSize,
} from '../src/renderer/page-grid-layout'
import { pageGridStrings } from '../src/renderer/i18n/strings-page-grid'

const memoryStorage = (initial?: Record<string, string>) => {
  const mem = new Map(Object.entries(initial ?? {}))
  return {
    mem,
    storage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    },
  }
}

describe('page-grid pure layout and sizing helpers', () => {
  it('clamps and steps tile sizes within bounds', () => {
    expect(clampPageGridSize(PAGE_GRID_SIZE_MIN - 50)).toBe(PAGE_GRID_SIZE_MIN)
    expect(clampPageGridSize(PAGE_GRID_SIZE_MAX + 50)).toBe(PAGE_GRID_SIZE_MAX)
    expect(clampPageGridSize(Number.NaN)).toBe(PAGE_GRID_SIZE_DEFAULT)
    expect(clampPageGridSize(205.6)).toBe(206)

    expect(stepPageGridSize(180, 1)).toBe(180 + PAGE_GRID_SIZE_STEP)
    expect(stepPageGridSize(180, -1)).toBe(180 - PAGE_GRID_SIZE_STEP)
    expect(stepPageGridSize(PAGE_GRID_SIZE_MAX, 1)).toBe(PAGE_GRID_SIZE_MAX)
    expect(stepPageGridSize(PAGE_GRID_SIZE_MIN, -1)).toBe(PAGE_GRID_SIZE_MIN)
  })

  it('persists and restores tile sizes safely', () => {
    const { mem, storage } = memoryStorage()
    expect(loadPageGridSize(storage)).toBe(PAGE_GRID_SIZE_DEFAULT)
    savePageGridSize(260, storage)
    expect(mem.get(PAGE_GRID_SIZE_KEY)).toBe('260')
    expect(loadPageGridSize(storage)).toBe(260)

    mem.set(PAGE_GRID_SIZE_KEY, '9999')
    expect(loadPageGridSize(storage)).toBe(PAGE_GRID_SIZE_MAX)

    const broken = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
      setItem: (): void => {
        throw new Error('denied')
      },
    }
    expect(loadPageGridSize(broken)).toBe(PAGE_GRID_SIZE_DEFAULT)
    expect(() => savePageGridSize(200, broken)).not.toThrow()
  })

  it('computes exact auto-fill column counts matching CSS grid', () => {
    const track = pageGridTrackWidth(180)
    expect(track).toBe(180 + PAGE_GRID_ITEM_PAD * 2)
    // Exact width for 4 columns: padX*2 + 4*track + 3*gap
    const exact4 = PAGE_GRID_PAD_X * 2 + 4 * track + 3 * PAGE_GRID_GAP
    expect(pageGridColumns(exact4, 180)).toBe(4)
    expect(pageGridColumns(exact4 - 1, 180)).toBe(3)
    expect(pageGridColumns(120, 180)).toBe(1)
  })

  it('keeps normal portrait/landscape boxes at full tileSize and clamps ultra-tall pages', () => {
    // A4 portrait (595 x 842) and landscape (842 x 595)
    expect(pageGridBoxWidth(180, 595, 842)).toBe(180)
    expect(pageGridBoxWidth(180, 842, 595)).toBe(180)
    // 1:5 banner page: max height is 180 * 1.8 = 324 → width = floor(324 * 0.2) = 64
    expect(pageGridBoxWidth(180, 100, 500)).toBe(64)
    expect(pageGridContentWidth(180)).toBe(176)
  })

  it('moves grid focus by row/column on arrow keys and Home/End', () => {
    expect(pageGridNextIndex(0, 10, 4, 'ArrowRight')).toBe(1)
    expect(pageGridNextIndex(0, 10, 4, 'ArrowLeft')).toBe(0)
    expect(pageGridNextIndex(1, 10, 4, 'ArrowDown')).toBe(5)
    expect(pageGridNextIndex(7, 10, 4, 'ArrowDown')).toBe(9)
    expect(pageGridNextIndex(5, 10, 4, 'ArrowUp')).toBe(1)
    expect(pageGridNextIndex(2, 10, 4, 'ArrowUp')).toBe(0)
    expect(pageGridNextIndex(5, 10, 4, 'Home')).toBe(0)
    expect(pageGridNextIndex(5, 10, 4, 'End')).toBe(9)
    expect(pageGridNextIndex(5, 10, 4, 'Enter')).toBeNull()
    expect(pageGridNextIndex(0, 0, 4, 'ArrowRight')).toBeNull()
  })

  it('computes drop indicator side matching movePage/moveBlockOrder landing rules', () => {
    expect(pageGridDropSide(null, 2, [], 2)).toBeNull()
    expect(pageGridDropSide(2, 2, [2], 2)).toBeNull()
    expect(pageGridDropSide(1, 3, [1, 2, 3], 3)).toBeNull()
    expect(pageGridDropSide(1, 4, [1], 4)).toBe('after')
    expect(pageGridDropSide(4, 1, [4], 1)).toBe('before')
  })
})

describe('page-grid i18n bundle', () => {
  const dicts = pageGridStrings as Record<string, Record<string, string>>
  const zhKeys = Object.keys(dicts.zh!).sort()

  it('covers all supported languages with matching keys, placeholders and non-empty labels', () => {
    expect(Object.keys(dicts).sort()).toEqual([...LANGS].sort())
    const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
    for (const lang of LANGS) {
      expect(Object.keys(dicts[lang]!).sort(), lang).toEqual(zhKeys)
      for (const key of zhKeys) {
        const val = dicts[lang]![key]!
        expect(val.trim().length, `${lang}.${key}`).toBeGreaterThan(0)
        expect(placeholders(val), `${lang}.${key}`).toEqual(placeholders(dicts.zh![key]!))
      }
    }
  })

  it('does not leave core labels untranslated in English', () => {
    const en = dicts.en!
    for (const lang of LANGS) {
      if (lang === 'en') continue
      expect(dicts[lang]!.pageGrid, `${lang}.pageGrid`).not.toBe(en.pageGrid)
      expect(dicts[lang]!.pageGridClose, `${lang}.pageGridClose`).not.toBe(en.pageGridClose)
      expect(dicts[lang]!.pageGridTip, `${lang}.pageGridTip`).not.toBe(en.pageGridTip)
    }
  })
})

describe('PageGrid component behavior and lazy rendering', () => {
  let root: Root | null = null
  let container: HTMLDivElement | null = null
  let ioCallback: ((entries: IntersectionObserverEntry[]) => void) | null = null
  const observed: Element[] = []

  beforeAll(() => {
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
    Element.prototype.scrollIntoView = vi.fn()
  })

  beforeEach(() => {
    observed.length = 0
    ioCallback = null
    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = (entries) => cb(entries, this as unknown as IntersectionObserver)
      }
      observe(el: Element) {
        observed.push(el)
      }
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
  })

  afterEach(async () => {
    if (root) await act(async () => root?.unmount())
    container?.remove()
    root = null
    container = null
    vi.unstubAllGlobals()
  })

  function makeFakeDoc() {
    const renderCalls: number[] = []
    const doc = {
      getPage: vi.fn(async (pageNo: number) => ({
        rotate: 0,
        getViewport: ({ scale }: { scale: number }) => ({
          width: 600 * scale,
          height: 800 * scale,
        }),
        render: vi.fn(() => {
          renderCalls.push(pageNo)
          return { promise: Promise.resolve(), cancel: vi.fn() }
        }),
      })),
    } as unknown as PDFDocumentProxy
    return { doc, renderCalls }
  }

  it('only renders canvases for visible tiles in a 200-page document', async () => {
    const { doc, renderCalls } = makeFakeDoc()
    const visList = Array.from({ length: 200 }, (_, i) => i)
    const gridRef = createRef<HTMLDivElement>()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () => {
      root!.render(
        createElement(PageGrid, {
          gridRef,
          doc,
          lang: 'ko',
          visList,
          currentPage: 1,
          pickedPages: [],
          readOnly: false,
          nightMode: false,
          tileSize: 180,
          onTileSizeChange: vi.fn(),
          isBlankPage: () => false,
          dispSize: () => ({ width: 600, height: 800 }),
          rotDelta: () => 0,
          dragFrom: null,
          dragOver: null,
          onDragFromChange: vi.fn(),
          onDragOverChange: vi.fn(),
          onDropPages: vi.fn(),
          onSelectTile: vi.fn(),
          onOpenPage: vi.fn(),
          onClose: vi.fn(),
          onTileContextMenu: vi.fn(),
          onGapContextMenu: vi.fn(),
        }),
      )
      await Promise.resolve()
    })

    expect(container.querySelectorAll('.pdf-grid-item')).toHaveLength(200)
    // Nothing intersected yet → 0 PDF pages rasterized
    expect(renderCalls).toEqual([])

    // Simulate only pages 1..6 intersecting the viewport
    await act(async () => {
      ioCallback?.(
        observed
          .slice(0, 6)
          .map(
            (target) => ({ target, isIntersecting: true }) as unknown as IntersectionObserverEntry,
          ),
      )
      await Promise.resolve()
    })
    expect(renderCalls.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('handles selection, double-click, Enter, slider resize and context menu callbacks', async () => {
    const { doc } = makeFakeDoc()
    const onSelectTile = vi.fn()
    const onOpenPage = vi.fn()
    const onClose = vi.fn()
    const onTileSizeChange = vi.fn()
    const onTileContextMenu = vi.fn()
    const gridRef = createRef<HTMLDivElement>()

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    await act(async () => {
      root!.render(
        createElement(PageGrid, {
          gridRef,
          doc,
          lang: 'ko',
          visList: [0, 1, 2, 3],
          currentPage: 2,
          pickedPages: [1, 2],
          readOnly: false,
          nightMode: false,
          tileSize: 180,
          onTileSizeChange,
          isBlankPage: () => false,
          dispSize: () => ({ width: 600, height: 800 }),
          rotDelta: () => 0,
          dragFrom: null,
          dragOver: null,
          onDragFromChange: vi.fn(),
          onDragOverChange: vi.fn(),
          onDropPages: vi.fn(),
          onSelectTile,
          onOpenPage,
          onClose,
          onTileContextMenu,
          onGapContextMenu: vi.fn(),
        }),
      )
    })

    const tiles = container.querySelectorAll<HTMLElement>('.pdf-grid-item')
    expect(tiles[1]!.classList.contains('pdf-grid-item-active')).toBe(true)
    expect(tiles[1]!.classList.contains('pdf-grid-item-selected')).toBe(true)
    expect(tiles[2]!.classList.contains('pdf-grid-item-selected')).toBe(true)

    // Shift+click forwards shift modifier
    await act(async () => {
      tiles[3]!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    })
    expect(onSelectTile).toHaveBeenCalledWith(3, 3, { shift: true, toggle: false })

    // Double-click opens page (1-based)
    await act(async () => {
      tiles[2]!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(onOpenPage).toHaveBeenCalledWith(3)

    // Enter on focused tile opens that page
    tiles[0]!.focus()
    await act(async () => {
      tiles[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onOpenPage).toHaveBeenCalledWith(1)

    // Right-click opens shared context menu
    await act(async () => {
      tiles[1]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    })
    expect(onTileContextMenu).toHaveBeenCalledWith(expect.anything(), 1)

    // Larger button steps tile size up
    const largerBtn = container.querySelector<HTMLButtonElement>('button[aria-label="크게"]')!
    await act(async () => {
      largerBtn.click()
    })
    expect(onTileSizeChange).toHaveBeenCalledWith(180 + PAGE_GRID_SIZE_STEP)

    // Close button calls onClose
    const closeBtn = container.querySelector<HTMLButtonElement>('.pdf-grid-close-btn')!
    await act(async () => {
      closeBtn.click()
    })
    expect(onClose).toHaveBeenCalledOnce()
  })
})
