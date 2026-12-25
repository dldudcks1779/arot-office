import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  OcrTextLayer,
  buildOcrPageData,
  collectOcrBakeInserts,
  createOcrIdleGate,
  hasOcrBakeInserts,
  renderPageForOcr,
  runAutoOcr,
} from '../src/renderer/ocr-layer'
import type { OcrBakeCache, OcrImagePayload, OcrPageData } from '../src/renderer/ocr-layer'
import type { PdfOcrLine } from '../src/shared/ipc'
import { createSearchIndexCache, searchInIndex } from '../src/renderer/search'
import type { SearchIndex, SearchIndexCache } from '../src/renderer/search'

const GEOM = { pw: 600, ph: 800, rot: 0 }

const box = (x0: number, x1: number): [number, number, number, number] => [x0, 0.8, x1, 0.85]
const SEPARATOR: [number, number, number, number] = [0, 1, 0, 1]

describe('buildOcrPageData word joining', () => {
  it('keeps CJK characters unspaced so search matches the query as typed', () => {
    const line: PdfOcrLine = {
      text: '使用价值',
      confidence: 1,
      box: box(0.1, 0.5),
      chars: [
        { text: '使', box: box(0.1, 0.2) },
        { text: '用', box: box(0.2, 0.3) },
        { text: '价', box: box(0.3, 0.4) },
        { text: '值', box: box(0.4, 0.5) },
      ],
    }
    const data = buildOcrPageData([line], GEOM)!
    expect(data.entry.text).toBe('使用价值\n')
    expect(data.entry.lower.includes('使用价值')).toBe(true)
    expect(data.words.map((w) => w.text)).toEqual(['使', '用', '价', '值'])
    expect(data.words.every((w) => !w.spaceAfter)).toBe(true)
  })

  it('keeps a single space where the OCR stream had a separator', () => {
    const line: PdfOcrLine = {
      text: 'hello world',
      confidence: 1,
      box: box(0.1, 0.6),
      chars: [
        ...[...'hello'].map((t) => ({ text: t, box: box(0.1, 0.3) })),
        { text: ' ', box: SEPARATOR },
        ...[...'world'].map((t) => ({ text: t, box: box(0.35, 0.6) })),
      ],
    }
    const data = buildOcrPageData([line], GEOM)!
    expect(data.entry.text).toBe('hello world\n')
    expect(data.words.map((w) => w.text)).toEqual(['hello', 'world'])
    expect(data.words[0]!.spaceAfter).toBe(true)
    expect(data.words[1]!.spaceAfter).toBe(true)
  })

  it('drops Windows-style segmentation separators between CJK words', () => {
    // Windows OcrLine.Text space-joins its CJK words; the helper marks those
    // separators with zero boxes. They must not become spaces in the index.
    const line: PdfOcrLine = {
      text: '使用 价值',
      confidence: 1,
      box: box(0.1, 0.5),
      chars: [
        { text: '使', box: box(0.1, 0.2) },
        { text: '用', box: box(0.2, 0.3) },
        { text: ' ', box: [0, 0, 0, 0] },
        { text: '价', box: box(0.3, 0.4) },
        { text: '值', box: box(0.4, 0.5) },
      ],
    }
    const data = buildOcrPageData([line], GEOM)!
    expect(data.entry.text).toBe('使用价值\n')
  })

  it('keeps real Korean word spaces (Hangul is space-delimited)', () => {
    const line: PdfOcrLine = {
      text: '사용 가치',
      confidence: 1,
      box: box(0.1, 0.5),
      chars: [
        { text: '사', box: box(0.1, 0.15) },
        { text: '용', box: box(0.15, 0.2) },
        { text: ' ', box: SEPARATOR },
        { text: '가', box: box(0.25, 0.3) },
        { text: '치', box: box(0.3, 0.35) },
      ],
    }
    const data = buildOcrPageData([line], GEOM)!
    expect(data.entry.text).toBe('사용 가치\n')
    expect(data.words[data.words.length - 1]!.spaceAfter).toBe(true)
  })

  it('keeps the space on a CJK/Latin boundary', () => {
    const line: PdfOcrLine = {
      text: '对比 Windows 系统',
      confidence: 1,
      box: box(0.1, 0.7),
      chars: [
        { text: '对', box: box(0.1, 0.15) },
        { text: '比', box: box(0.15, 0.2) },
        { text: ' ', box: SEPARATOR },
        ...[...'Windows'].map((t) => ({ text: t, box: box(0.25, 0.45) })),
        { text: ' ', box: SEPARATOR },
        { text: '系', box: box(0.5, 0.55) },
        { text: '统', box: box(0.55, 0.6) },
      ],
    }
    const data = buildOcrPageData([line], GEOM)!
    expect(data.entry.text).toBe('对比 Windows 系统\n')
  })

  it('no-space rule follows the shared script table: thai suppressed, fullwidth punct line-end', () => {
    const thai: PdfOcrLine = {
      text: 'มูลค่า การใช้',
      confidence: 1,
      box: box(0.1, 0.5),
      chars: [
        ...[...'มูลค่า'].map((t) => ({ text: t, box: box(0.1, 0.2) })),
        { text: ' ', box: [0, 0, 0, 0] as [number, number, number, number] },
        ...[...'การใช้'].map((t) => ({ text: t, box: box(0.25, 0.35) })),
      ],
    }
    const punct: PdfOcrLine = {
      text: '确认！',
      confidence: 1,
      box: box(0.1, 0.3),
      chars: [
        { text: '确', box: box(0.1, 0.15) },
        { text: '认', box: box(0.15, 0.2) },
        { text: '！', box: box(0.2, 0.25) },
      ],
    }
    const data = buildOcrPageData([thai, punct], GEOM)!
    expect(data.entry.text).toBe('มูลค่าการใช้\n确认！\n')
    expect(data.words[data.words.length - 1]!.spaceAfter).toBe(false)
  })

  it('offsets in index items match the joined text', () => {
    const line: PdfOcrLine = {
      text: '第一篇 商品',
      confidence: 1,
      box: box(0.1, 0.7),
      chars: [
        { text: '第', box: box(0.1, 0.2) },
        { text: '一', box: box(0.2, 0.3) },
        { text: '篇', box: box(0.3, 0.4) },
        { text: ' ', box: SEPARATOR },
        { text: '商', box: box(0.45, 0.55) },
        { text: '品', box: box(0.55, 0.65) },
      ],
    }
    // the Han|Han separator is dropped (queries are typed without it)
    const data = buildOcrPageData([line], GEOM)!
    expect(data.entry.text).toBe('第一篇商品\n')
    for (const item of data.entry.items) {
      expect(data.entry.text.slice(item.start, item.end).trim().length).toBeGreaterThan(0)
    }
    const shang = data.entry.items[3]!
    expect(data.entry.text.slice(shang.start, shang.end)).toBe('商')
  })

  it('folds case length-preservingly so OCR offsets agree with text-layer search (genoffice#1130)', () => {
    const line: PdfOcrLine = {
      text: '\u0130stanbul Ankara',
      confidence: 1,
      box: box(0.1, 0.9),
      chars: [
        { text: '\u0130stanbul', box: box(0.1, 0.5) },
        { text: ' ', box: SEPARATOR },
        { text: 'Ankara', box: box(0.55, 0.9) },
      ],
    }
    const data = buildOcrPageData([line], GEOM)!
    expect(data.entry.lower.length).toBe(data.entry.text.length)
    const dotted = searchInIndex([data.entry], '\u0130stanbul')
    expect(dotted).toHaveLength(1)
    const ankara = searchInIndex([data.entry], 'ankara')
    expect(ankara).toHaveLength(1)
    const ankaraItem = data.entry.items[1]!
    expect(ankara[0]!.rects[0]![0]).toBeCloseTo(ankaraItem.x, 5)
  })
})

/** A document whose pages carry no text (scanned) unless `texts[i]` is set.
    Counts text extractions so the pass can be checked for reusing the shared index. */
function scannedDoc(
  count: number,
  texts: (string | null)[] = [],
): { doc: PDFDocumentProxy; extractions: number[] } {
  const extractions: number[] = []
  const doc = {
    numPages: count,
    getPage: async (n: number) => {
      extractions.push(n)
      const text = texts[n - 1] ?? null
      return {
        getTextContent: async () => ({
          items:
            text === null
              ? []
              : [{ str: text, transform: [1, 0, 0, 1, 0, 700], width: 10, height: 12 }],
        }),
      }
    },
  } as unknown as PDFDocumentProxy
  return { doc, extractions }
}

const LINE: PdfOcrLine = { text: 'recognized', confidence: 1, box: [0.1, 0.8, 0.9, 0.85] }

/** Drive the pass with fakes: the renderer and the platform engine are injected,
    so the loop itself (order, cap, cancel, reporting) is what gets exercised. */
async function runPass(
  doc: PDFDocumentProxy,
  opts: {
    fromPage?: number | (() => number)
    cache?: SearchIndexCache
    signal?: AbortSignal
    abortAfter?: (calls: number, controller: AbortController) => void
    engine?: (calls: number, origIdx: number) => PdfOcrLine[] | null
    render?: (origIdx: number) => Promise<OcrImagePayload | null>
    beforeStep?: (signal: AbortSignal) => Promise<void>
  },
) {
  const controller = new AbortController()
  const recognized: number[] = []
  /** What `onPage` handed over, keyed the way the app keys its OCR page map */
  const pages = new Map<number, OcrPageData>()
  const progress: [number, number][] = []
  let engineCalls = 0
  let lastOrigIdx = 0
  const fromPage = typeof opts.fromPage === 'function' ? opts.fromPage : () => opts.fromPage ?? 0
  const result = await runAutoOcr({
    doc,
    cache: opts.cache ?? createSearchIndexCache(),
    fromPage,
    signal: opts.signal ?? controller.signal,
    geom: () => GEOM,
    render: async (_doc, origIdx) => {
      lastOrigIdx = origIdx
      return opts.render ? opts.render(origIdx) : 'png'
    },
    ocrPage: async () => {
      engineCalls += 1
      opts.abortAfter?.(engineCalls, controller)
      return opts.engine ? opts.engine(engineCalls, lastOrigIdx) : [LINE]
    },
    onPage: (origIdx, data) => {
      recognized.push(origIdx)
      pages.set(origIdx, data)
    },
    onProgress: (done, total) => progress.push([done, total]),
    ...(opts.beforeStep ? { beforeStep: opts.beforeStep } : {}),
  })
  return { result, recognized, pages, progress, engineCalls }
}

const span = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i)

describe('runAutoOcr', () => {
  it('recognizes every scanned page without a fixed page cap and makes far pages searchable', async () => {
    // 100 scanned pages: runs to completion with no 40-page cap
    const { doc } = scannedDoc(100)
    const cache = createSearchIndexCache()
    const { result, recognized, pages, engineCalls } = await runPass(doc, { cache })
    expect(result.stop).toBe('complete')
    expect(result.total).toBe(100)
    expect(result.done).toBe(100)
    expect(result.remaining).toBe(0)
    expect(engineCalls).toBe(100)
    expect(recognized).toEqual(span(0, 100))

    const base = await cache.get(doc)
    const merged: SearchIndex = base.map((entry, i) => pages.get(i)?.entry ?? entry)
    const hits = new Set(searchInIndex(merged, 'recognized').map((m) => m.pageIndex))
    expect(hits.has(40)).toBe(true)
    expect(hits.has(99)).toBe(true)
  })

  it('completes once every page has been attempted even when rendering fails', async () => {
    const { doc } = scannedDoc(10)
    const { result, engineCalls } = await runPass(doc, { render: async () => null })
    expect(result.stop).toBe('complete')
    expect(result.done).toBe(0)
    expect(result.remaining).toBe(0)
    expect(engineCalls).toBe(0)
  })

  it('stops when the user cancels, keeping the page already paid for', async () => {
    const { doc } = scannedDoc(50)
    const { result, recognized, engineCalls } = await runPass(doc, {
      abortAfter: (_calls, controller) => controller.abort(),
    })
    expect(result.stop).toBe('cancelled')
    expect(result.done).toBe(1)
    expect(result.remaining).toBe(49)
    expect(recognized).toEqual([0])
    expect(engineCalls).toBe(1)
  })

  it('extracts the document text once when the index is already cached', async () => {
    // search / paragraph boxes / AI built the index first; the pass must reuse it
    const { doc, extractions } = scannedDoc(3)
    const cache = createSearchIndexCache()
    await cache.get(doc)
    expect(extractions).toEqual([1, 2, 3])
    const { result } = await runPass(doc, { cache })
    expect(result.stop).toBe('complete')
    expect(result.done).toBe(3)
    expect(extractions).toEqual([1, 2, 3])
  })

  it('visits scanned pages from the current page and wraps around', async () => {
    const { doc } = scannedDoc(4)
    const { result, recognized } = await runPass(doc, { fromPage: 2 })
    expect(result.stop).toBe('complete')
    expect(recognized).toEqual([2, 3, 0, 1])
  })

  it('prioritizes the page the user jumps to next, continues from there, wraps around, and never duplicates', async () => {
    const { doc } = scannedDoc(10)
    let currentPage = 0
    const { result, recognized, engineCalls } = await runPass(doc, {
      fromPage: () => currentPage,
      engine: (calls) => {
        // After page 0 and page 1 finish, the user jumps to page 7;
        // after page 8 finishes, the user jumps back to already-recognized page 0
        if (calls === 2) currentPage = 7
        if (calls === 4) currentPage = 0
        return [LINE]
      },
    })
    expect(result.stop).toBe('complete')
    expect(result.done).toBe(10)
    expect(result.remaining).toBe(0)
    expect(engineCalls).toBe(10)
    // 0, 1 -> jump to 7 -> 7, 8 -> jump to 0 (already done, next unrecognized is 2) -> 2,3,4,5,6,9
    expect(recognized).toEqual([0, 1, 7, 8, 2, 3, 4, 5, 6, 9])
    expect(new Set(recognized).size).toBe(10)
  })

  it('when the user jumps to a digital page, recognizes the next scanned page after it without duplicating', async () => {
    // Pages 0, 1, 2, 4, 5 are scanned; page 3 has digital text
    const { doc } = scannedDoc(6, [null, null, null, 'digital page with real text', null, null])
    let currentPage = 0
    const { result, recognized } = await runPass(doc, {
      fromPage: () => currentPage,
      engine: (calls) => {
        if (calls === 1) currentPage = 3
        return [LINE]
      },
    })
    expect(result.stop).toBe('complete')
    expect(result.total).toBe(5)
    expect(recognized).toEqual([0, 4, 5, 1, 2])
    expect(new Set(recognized).size).toBe(5)
  })

  it('recognizes only the scanned pages of a mixed document', async () => {
    const { doc } = scannedDoc(3, [
      'a page of born-digital text here',
      null,
      'more real text on this page',
    ])
    const { result, recognized } = await runPass(doc, {})
    expect(result.stop).toBe('complete')
    expect(result.total).toBe(1)
    expect(recognized).toEqual([1])
  })

  it('stops at the first null answer: no OCR engine on this platform', async () => {
    const { doc } = scannedDoc(20)
    const { result, engineCalls } = await runPass(doc, {
      engine: () => null,
    })
    expect(result.stop).toBe('noEngine')
    expect(engineCalls).toBe(1)
  })

  it('reports the page totals as it goes, before the first page lands', async () => {
    const { doc } = scannedDoc(3)
    const { progress } = await runPass(doc, {})
    expect(progress[0]).toEqual([0, 3])
    expect(progress[progress.length - 1]).toEqual([2, 3])
  })

  it('stops immediately when handed an already-aborted signal', async () => {
    const { doc } = scannedDoc(10)
    const controller = new AbortController()
    controller.abort()
    const { result, engineCalls } = await runPass(doc, {
      signal: controller.signal,
    })
    expect(result.stop).toBe('cancelled')
    expect(result.done).toBe(0)
    expect(result.remaining).toBe(10)
    expect(engineCalls).toBe(0)
  })

  it('calls beforeStep before indexing and before each page, and aborts before indexing when cancelled during initial pause', async () => {
    const { doc, extractions } = scannedDoc(3)
    const steps: string[] = []
    const { result, recognized } = await runPass(doc, {
      beforeStep: async () => {
        steps.push('pause')
      },
    })
    expect(result.stop).toBe('complete')
    expect(recognized).toEqual([0, 1, 2])
    // 1 before cache.get + 3 before each scanned page
    expect(steps).toHaveLength(4)
    expect(extractions).toEqual([1, 2, 3])

    // Aborting during the initial pause must skip indexing the document altogether
    const { doc: doc2, extractions: extractions2 } = scannedDoc(5)
    const controller = new AbortController()
    const { result: abortedResult, engineCalls } = await runPass(doc2, {
      signal: controller.signal,
      beforeStep: async () => {
        controller.abort()
      },
    })
    expect(abortedResult).toEqual({ stop: 'cancelled', done: 0, total: 0, remaining: 0 })
    expect(extractions2).toEqual([])
    expect(engineCalls).toBe(0)
  })
})

describe('renderPageForOcr', () => {
  it('encodes via async PNG toBlob into raw Uint8Array and releases the canvas backing store', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const toDataUrlSpy = vi.fn(() => 'data:image/png;base64,SHOULD_NOT_BE_CALLED')
    let createdCanvas: {
      width: number
      height: number
      getContext: ReturnType<typeof vi.fn>
      toBlob: ReturnType<typeof vi.fn>
      toDataURL: ReturnType<typeof vi.fn>
    } | null = null
    const fillRect = vi.fn()
    const origCreate = document.createElement.bind(document)
    const createSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        const fake = {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ({ fillStyle: '', fillRect })),
          toBlob: vi.fn((cb: (b: Blob | null) => void, mime?: string, quality?: number) => {
            expect(mime).toBe('image/png')
            expect(quality).toBeUndefined()
            expect(fake.width).toBeGreaterThan(0)
            expect(fake.height).toBeGreaterThan(0)
            cb({
              size: pngBytes.byteLength,
              arrayBuffer: async () => pngBytes.buffer.slice(0),
            } as unknown as Blob)
          }),
          toDataURL: toDataUrlSpy,
        }
        createdCanvas = fake
        return fake as unknown as HTMLElement
      }
      return origCreate(tag)
    })

    try {
      const fakeDoc = {
        getPage: async () => ({
          getViewport: ({ scale }: { scale: number }) => ({
            width: 600 * scale,
            height: 800 * scale,
          }),
          render: () => ({ promise: Promise.resolve() }),
        }),
      } as unknown as PDFDocumentProxy

      const out = await renderPageForOcr(fakeDoc, 0, GEOM)
      expect(out).toBeInstanceOf(Uint8Array)
      expect(Array.from(out as Uint8Array)).toEqual(Array.from(pngBytes))
      expect(toDataUrlSpy).not.toHaveBeenCalled()
      expect(fillRect).toHaveBeenCalledTimes(1)
      // Canvas backing store released in finally
      expect(createdCanvas?.width).toBe(0)
      expect(createdCanvas?.height).toBe(0)
    } finally {
      createSpy.mockRestore()
    }
  })

  it('still releases the canvas backing store when rendering fails', async () => {
    let createdCanvas: { width: number; height: number } | null = null
    const origCreate = document.createElement.bind(document)
    const createSpy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        const fake = {
          width: 0,
          height: 0,
          getContext: () => null,
          toBlob: vi.fn(),
          toDataURL: vi.fn(),
        }
        createdCanvas = fake
        return fake as unknown as HTMLElement
      }
      return origCreate(tag)
    })

    try {
      const failingDoc = {
        getPage: async () => ({
          getViewport: () => ({ width: 1200, height: 1600 }),
          render: () => ({ promise: Promise.reject(new Error('render failed')) }),
        }),
      } as unknown as PDFDocumentProxy

      expect(await renderPageForOcr(failingDoc, 0, GEOM)).toBeNull()
      expect(createdCanvas?.width).toBe(0)
      expect(createdCanvas?.height).toBe(0)
    } finally {
      createSpy.mockRestore()
    }
  })
})

describe('lazy per-page cached OCR bake inserts', () => {
  it('reuses cached inserts for unchanged pages instead of rebuilding O(N^2)', () => {
    const p0 = buildOcrPageData([LINE], GEOM)!
    const p1 = buildOcrPageData([LINE], GEOM)!
    const pages = new Map<number, OcrPageData>([[0, p0]])
    const patches = new Map<number, [number, number, number, number][]>()
    const cache: OcrBakeCache = new Map()
    const builtPages: number[] = []
    const spyBuild = vi.fn((origIdx: number) => {
      builtPages.push(origIdx)
      return [
        {
          pageIndex: origIdx,
          origin: [0, 0] as [number, number],
          text: `p${origIdx}`,
          fontSize: 12,
          color: [255, 255, 255] as [number, number, number],
          invisible: true,
        },
      ]
    })

    expect(hasOcrBakeInserts(pages, patches)).toBe(true)
    const first = collectOcrBakeInserts(pages, patches, () => GEOM, cache, spyBuild)
    expect(first.map((x) => x.text)).toEqual(['p0'])
    expect(builtPages).toEqual([0])

    // Add page 1: only page 1 is built, page 0 comes from cache
    pages.set(1, p1)
    const second = collectOcrBakeInserts(pages, patches, () => GEOM, cache, spyBuild)
    expect(second.map((x) => x.text)).toEqual(['p0', 'p1'])
    expect(builtPages).toEqual([0, 1])

    // Patch covering every word on page 0: page 0 is invalidated and omitted, page 1 stays cached
    patches.set(0, [[0, 0, 600, 800]])
    const third = collectOcrBakeInserts(pages, patches, () => GEOM, cache, spyBuild)
    expect(third.map((x) => x.text)).toEqual(['p1'])
    expect(builtPages).toEqual([0, 1])

    // Patch covering page 1 too: hasOcrBakeInserts becomes false
    patches.set(1, [[0, 0, 600, 800]])
    expect(hasOcrBakeInserts(pages, patches)).toBe(false)
  })
})

describe('createOcrIdleGate', () => {
  it('waits until scrolling quiets and visible page renders settle, bounded by maxRenderWaitMs', async () => {
    let now = 1000
    const lastScroll = 980
    let pendingRenders = 2
    let yielded = 0

    const gate = createOcrIdleGate({
      pendingVisibleRenders: () => pendingRenders,
      lastScrollAt: () => lastScroll,
      scrollQuietMs: 100,
      maxRenderWaitMs: 200,
      pollMs: 10,
      now: () => {
        now += 40
        // Simulate scroll quieting after a couple ticks, and renders finishing right after
        if (now > 1160) pendingRenders = 0
        return now
      },
      yieldTurn: async () => {
        yielded += 1
      },
    })

    await gate(new AbortController().signal)
    expect(now).toBeGreaterThanOrEqual(1160)
    expect(yielded).toBe(1)

    // Bounded wait: a stuck visible render must not stall OCR forever
    let stuckNow = 0
    const stuckGate = createOcrIdleGate({
      pendingVisibleRenders: () => 1,
      lastScrollAt: () => 0,
      maxRenderWaitMs: 60,
      pollMs: 5,
      now: () => {
        stuckNow += 30
        return stuckNow
      },
      yieldTurn: async () => {},
    })
    await stuckGate(new AbortController().signal)
    expect(stuckNow).toBeGreaterThanOrEqual(60)
  })

  it('wakes up immediately when aborted mid-wait', async () => {
    const controller = new AbortController()
    const gate = createOcrIdleGate({
      pendingVisibleRenders: () => 1,
      lastScrollAt: () => Date.now(),
      scrollQuietMs: 60_000,
      maxRenderWaitMs: 60_000,
      pollMs: 60_000,
      yieldTurn: async () => {},
    })
    const started = Date.now()
    const pending = gate(controller.signal)
    controller.abort()
    await pending
    expect(Date.now() - started).toBeLessThan(500)
  })
})

describe('OcrTextLayer', () => {
  it('filters words covered by scan patches while keeping data stable for memoization', () => {
    const line: PdfOcrLine = {
      text: 'hello world',
      confidence: 1,
      box: box(0.1, 0.9),
      chars: [
        ...[...'hello'].map((t) => ({ text: t, box: box(0.1, 0.3) })),
        { text: ' ', box: SEPARATOR },
        ...[...'world'].map((t) => ({ text: t, box: box(0.6, 0.9) })),
      ],
    }
    const data = buildOcrPageData([line], GEOM)!
    // Cover only the left word ("hello")
    const html = renderToStaticMarkup(
      createElement(OcrTextLayer, {
        data,
        geom: GEOM,
        scale: 1,
        covers: [[0, 0, 300, 800]],
      }),
    )
    expect(html).not.toContain('hello')
    expect(html).toContain('world')
  })
})
