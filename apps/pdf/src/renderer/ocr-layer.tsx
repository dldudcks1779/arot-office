/**
 * OCR text layer for scanned pages (issue #119): the platform system engine
 * returns line/word boxes; this module converts them into (a) a synthetic,
 * selectable transparent text overlay and (b) a PageEntry that patches the
 * search index — everything downstream (search, selection quads, markups,
 * AI tools) then works on scanned pages unchanged.
 *
 * Word boxes are stored in PDF user space (like markups), so unsaved page
 * rotations re-project them instead of invalidating the recognition.
 */
import { memo, type ReactElement } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PdfOcrLine, TextInsertInput } from '../shared/ipc'
import { geomDispSize, pdfRectToCss, viewToPdf } from './annotations'
import type { PageGeom } from './annotations'
import { buildOcrBakeInserts } from './ocr-bake'
import { coveredByScanPatch } from './scan-edit'
import type { PageEntry } from './search'
import type { SearchIndexCache } from './search'
import { measurePt } from './text-wrap'
import { foldCase } from '@genoffice/ui'
import { isNoSpaceScript, scriptOf } from '../../../../packages/pdf2docx/src/script'

export interface OcrWord {
  text: string
  /** PDF user space [x1,y1,x2,y2] */
  rect: [number, number, number, number]
  /** Render a space after this word so DOM copy keeps real word gaps */
  spaceAfter: boolean
}

export interface OcrPageData {
  entry: PageEntry
  words: OcrWord[]
}

/** Vision emits degenerate boxes for separators (spaces): full-image or zero-width */
const isSeparatorBox = (b: [number, number, number, number]): boolean =>
  b[2] - b[0] <= 0 || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 1)

/** Ignore noise the engine is unsure about (stray marks, bleed-through) */
const MIN_LINE_CONFIDENCE = 0.3

/** normalized bottom-left box (relative to the rendered display image) → display-space box at scale 1 */
function boxToDisp(
  b: [number, number, number, number],
  disp: { width: number; height: number },
): { left: number; top: number; right: number; bottom: number } {
  return {
    left: b[0] * disp.width,
    top: (1 - b[3]) * disp.height,
    right: b[2] * disp.width,
    bottom: (1 - b[1]) * disp.height,
  }
}

function dispToPdfRect(
  geom: PageGeom,
  d: { left: number; top: number; right: number; bottom: number },
): [number, number, number, number] {
  const [ax, ay] = viewToPdf(geom, d.left, d.top)
  const [bx, by] = viewToPdf(geom, d.right, d.bottom)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]
}

interface LineWord {
  text: string
  box: [number, number, number, number]
  /** A real separator (space) preceded this word in the OCR stream. CJK scripts
      emit one word per character with no separators — joining them with spaces
      would corrupt the searchable text (`使 用 价 值` never matches `使用价值`). */
  gap: boolean
}

/** Split one OCR line into words: char boxes when present (chars of a word share
    its box; separators carry degenerate boxes), whole-line fallback otherwise */
function lineWords(line: PdfOcrLine): LineWord[] {
  if (!line.chars || line.chars.length === 0) {
    const text = line.text.trim()
    return text ? [{ text, box: line.box, gap: false }] : []
  }
  const words: LineWord[] = []
  let cur: LineWord | null = null
  let sep = false
  for (const c of line.chars) {
    if (isSeparatorBox(c.box) || c.text.trim() === '') {
      if (cur) words.push(cur)
      cur = null
      sep = true
      continue
    }
    if (cur && c.box[0] === cur.box[0] && c.box[2] === cur.box[2]) cur.text += c.text
    else {
      if (cur) words.push(cur)
      cur = { text: c.text, box: [...c.box] as [number, number, number, number], gap: sep }
      sep = false
    }
  }
  if (cur) words.push(cur)
  return words.length > 0 ? lineWordsFallback(words, line) : []
}

/** Guard against helpers whose char boxes don't cover the text: fall back to the line box */
function lineWordsFallback(words: LineWord[], line: PdfOcrLine): LineWord[] {
  const joined = words.map((w) => w.text).join(' ')
  // char boxes lost most of the text (some engines only box a prefix): keep the line whole
  if (joined.length < line.text.trim().length * 0.5) {
    const text = line.text.trim()
    return text ? [{ text, box: line.box, gap: false }] : []
  }
  return words
}

/** No-space scripts (cjk/kana/thai, NOT hangul — Korean spaces are real) via
    the shared pdf2docx classifier, so the viewer and the converter agree. */
const noSpaceEdge = (code: number | undefined): boolean =>
  code !== undefined && isNoSpaceScript(scriptOf(code))
const endsNoSpaceScript = (text: string): boolean => noSpaceEdge([...text].pop()?.codePointAt(0))
const startsNoSpaceScript = (text: string): boolean => noSpaceEdge(text.codePointAt(0))

/** A separator between two no-space-script neighbors is engine word
    segmentation, not a real space (Windows OcrLine.Text space-joins its CJK
    words) — writing it into the index would break search the same way
    unconditional joining did. */
const realSpace = (prev: LineWord, next: LineWord): boolean =>
  next.gap && !(endsNoSpaceScript(prev.text) && startsNoSpaceScript(next.text))

/** OCR lines (normalized, display orientation) → search-index entry + overlay words */
export function buildOcrPageData(lines: PdfOcrLine[], geom: PageGeom): OcrPageData | null {
  const disp = geomDispSize(geom)
  let text = ''
  const items: PageEntry['items'] = []
  const words: OcrWord[] = []
  for (const line of lines) {
    if (line.confidence < MIN_LINE_CONFIDENCE) continue
    const lw = lineWords(line)
    if (lw.length === 0) continue
    for (let i = 0; i < lw.length; i++) {
      const w = lw[i]!
      const rect = dispToPdfRect(geom, boxToDisp(w.box, disp))
      if (i > 0 && realSpace(lw[i - 1]!, w)) text += ' '
      const start = text.length
      text += w.text
      items.push({
        start,
        end: text.length,
        x: rect[0],
        y: rect[1],
        w: rect[2] - rect[0],
        h: rect[3] - rect[1],
      })
      const last = i === lw.length - 1
      words.push({
        text: w.text,
        rect,
        spaceAfter: last ? !endsNoSpaceScript(w.text) : realSpace(w, lw[i + 1]!),
      })
    }
    text += '\n'
  }
  if (items.length === 0) return null
  return { entry: { text, lower: foldCase(text), items }, words }
}

/** True when a page has effectively no extractable text (scanned candidate).
    Shared with the AI read_pages fallback so both sides agree on what "scanned" means. */
export const isScannedText = (text: string): boolean => text.replace(/\s/g, '').length < 8

export const isScannedEntry = (entry: PageEntry): boolean => isScannedText(entry.text)

/** Encoded page image handed from the renderer to the OCR IPC bridge */
export type OcrImagePayload = string | Uint8Array

/** Async lossless PNG encode via `toBlob` so compression runs off the renderer
    main thread and sends raw bytes over IPC instead of a synchronous base64
    data URL. Falls back to `toDataURL` when `toBlob` is unavailable (e.g.
    minimal test DOMs). */
async function encodeCanvasForOcr(canvas: HTMLCanvasElement): Promise<OcrImagePayload | null> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), 'image/png')
      } catch {
        resolve(null)
      }
    })
    if (blob && blob.size > 0) {
      const buf = await blob.arrayBuffer()
      const bytes = new Uint8Array(buf)
      if (bytes.byteLength > 0) return bytes
    }
  }
  const png = canvas.toDataURL('image/png').split(',')[1]
  return png && png.length > 0 ? png : null
}

/** Render the page bitmap for recognition (display orientation, ~2k px long edge) */
export async function renderPageForOcr(
  doc: PDFDocumentProxy,
  origIdx: number,
  geom: PageGeom,
): Promise<OcrImagePayload | null> {
  const disp = geomDispSize(geom)
  const scale = Math.min(4, Math.max(1.5, 2048 / Math.max(disp.width, disp.height, 1)))
  let canvas: HTMLCanvasElement | null = null
  try {
    const page = await doc.getPage(origIdx + 1)
    const viewport = page.getViewport({ scale, rotation: ((geom.rot % 360) + 360) % 360 })
    canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    // White-backed opaque canvas: matches how PDFium/PdfPage flatten pages and
    // ensures Vision never sees transparent-background glyphs.
    const ctx = canvas.getContext('2d', { alpha: false })
    if (ctx) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    await page.render({ canvas, viewport }).promise
    return await encodeCanvasForOcr(canvas)
  } catch {
    return null
  } finally {
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}

export interface OcrIdleGateOptions {
  /** Number of visible viewport pages currently mid-render */
  pendingVisibleRenders: () => number
  /** Timestamp (ms) of the latest scroll interaction (0 if none) */
  lastScrollAt: () => number
  /** Minimum quiet time (ms) after scrolling before background OCR steps */
  scrollQuietMs?: number
  /** Max time (ms) to wait for pending visible renders before proceeding anyway */
  maxRenderWaitMs?: number
  /** Poll interval (ms) while waiting for scroll quiet or visible renders */
  pollMs?: number
  /** Clock source in ms (injectable for tests) */
  now?: () => number
  /** Yield one browser frame / idle slot once scroll and renders are quiet */
  yieldTurn?: (signal: AbortSignal) => Promise<void>
}

function waitMsAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function defaultYieldTurn(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  const g = globalThis as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number
    cancelIdleCallback?: (id: number) => void
  }
  if (typeof g.requestIdleCallback === 'function') {
    return new Promise<void>((resolve) => {
      const onAbort = () => {
        g.cancelIdleCallback?.(id)
        resolve()
      }
      const id = g.requestIdleCallback!(
        () => {
          signal.removeEventListener('abort', onAbort)
          resolve()
        },
        { timeout: 50 },
      )
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }
  return waitMsAbortable(16, signal)
}

/** Cooperative gate that yields background OCR while the user is scrolling or
    visible pages are rendering, then hands back a browser idle slice. Bounded
    so a cancelled/unmounted page render can never stall OCR. */
export function createOcrIdleGate(
  opts: OcrIdleGateOptions,
): (signal: AbortSignal) => Promise<void> {
  const scrollQuietMs = opts.scrollQuietMs ?? 150
  const maxRenderWaitMs = opts.maxRenderWaitMs ?? 400
  const pollMs = opts.pollMs ?? 24
  const now = opts.now ?? Date.now
  const yieldTurn = opts.yieldTurn ?? defaultYieldTurn

  return async (signal: AbortSignal): Promise<void> => {
    let renderWaitStart: number | null = null
    while (!signal.aborted) {
      const lastScroll = opts.lastScrollAt()
      if (lastScroll > 0) {
        const sinceScroll = now() - lastScroll
        if (sinceScroll < scrollQuietMs) {
          await waitMsAbortable(Math.min(scrollQuietMs - sinceScroll, pollMs), signal)
          continue
        }
      }
      if (opts.pendingVisibleRenders() > 0) {
        if (renderWaitStart === null) renderWaitStart = now()
        if (now() - renderWaitStart < maxRenderWaitMs) {
          await waitMsAbortable(pollMs, signal)
          continue
        }
      }
      break
    }
    if (!signal.aborted) await yieldTurn(signal)
  }
}

export interface OcrBakeCacheEntry {
  data: OcrPageData
  covers: readonly [number, number, number, number][] | undefined
  geomKey: string
  inserts: TextInsertInput[]
}

export type OcrBakeCache = Map<number, OcrBakeCacheEntry>

const pageGeomKey = (g: PageGeom): string =>
  `${g.pw}:${g.ph}:${g.rot}:${g.x0 ?? 0}:${g.y0 ?? 0}:${g.userUnit ?? 1}`

/** Fast check for save-time gating: true if any recognized page still has at
    least one word not covered by a pending scan patch. */
export function hasOcrBakeInserts(
  ocrPages: ReadonlyMap<number, OcrPageData>,
  scanPatches: ReadonlyMap<number, readonly [number, number, number, number][]>,
): boolean {
  for (const [origIdx, data] of ocrPages) {
    if (data.words.length === 0) continue
    const covers = scanPatches.get(origIdx)
    if (!covers || covers.length === 0) return true
    if (data.words.some((w) => !coveredByScanPatch(w.rect, covers))) return true
  }
  return false
}

/** Lazily build invisible OCR text inserts for save payloads, caching per page
    so incremental OCR completion never pays O(N^2) rebuilds during viewing. */
export function collectOcrBakeInserts(
  ocrPages: ReadonlyMap<number, OcrPageData>,
  scanPatches: ReadonlyMap<number, readonly [number, number, number, number][]>,
  getGeom: (origIdx: number) => PageGeom | undefined,
  cache: OcrBakeCache,
  buildPage: typeof buildOcrBakeInserts = buildOcrBakeInserts,
): TextInsertInput[] {
  if (ocrPages.size === 0) {
    cache.clear()
    return []
  }
  for (const key of cache.keys()) {
    if (!ocrPages.has(key)) cache.delete(key)
  }
  const out: TextInsertInput[] = []
  for (const [origIdx, data] of ocrPages) {
    const geom = getGeom(origIdx)
    if (!geom) continue
    const covers = scanPatches.get(origIdx)
    const geomKey = pageGeomKey(geom)
    const cached = cache.get(origIdx)
    if (cached && cached.data === data && cached.covers === covers && cached.geomKey === geomKey) {
      for (const input of cached.inserts) out.push(input)
      continue
    }
    const words =
      covers && covers.length > 0
        ? data.words.filter((w) => !coveredByScanPatch(w.rect, covers))
        : data.words
    const inserts = words.length > 0 ? buildPage(origIdx, words, geom) : []
    cache.set(origIdx, { data, covers, geomKey, inserts })
    for (const input of inserts) out.push(input)
  }
  return out
}

/** `cancelled`: the user stopped it. `noEngine`: no OCR engine on this platform.
    `complete`: every scanned page ran. */
export type AutoOcrStop = 'complete' | 'cancelled' | 'noEngine'

export interface AutoOcrResult {
  stop: AutoOcrStop
  /** Pages recognized this pass */
  done: number
  /** Scanned pages in the document */
  total: number
  /** Scanned pages this pass never reached (0 unless `cancelled` or `noEngine`) */
  remaining: number
}

/** Pick the next unrecognized scanned page at or after `cursor`, wrapping around. */
function pickNextScanned(
  scanned: readonly number[],
  remaining: ReadonlySet<number>,
  cursor: number,
): number | undefined {
  for (const idx of scanned) {
    if (idx >= cursor && remaining.has(idx)) return idx
  }
  for (const idx of scanned) {
    if (remaining.has(idx)) return idx
  }
  return undefined
}

/** Recognize every scanned page in the document sequentially, in the background
    (decision 0171: no fixed page cap because helper execution is non-blocking).
    Reads the shared text index (so the document is not extracted a second time).
    Before each page, checks `fromPage()`: if the user jumped to another page,
    recognizes that page (or the next unrecognized scanned page from there) next,
    wrapping around and never recognizing a page twice.
    `signal` stops the pass: the renderer wires it to the user's Stop and to the
    teardown of the effect that started it. */
export async function runAutoOcr(opts: {
  doc: PDFDocumentProxy
  cache: SearchIndexCache
  /** Current original page index the user is looking at, polled before each page. */
  fromPage: () => number
  signal: AbortSignal
  geom: (origIdx: number) => PageGeom
  render: (
    doc: PDFDocumentProxy,
    origIdx: number,
    geom: PageGeom,
  ) => Promise<OcrImagePayload | null>
  ocrPage: (image: OcrImagePayload) => Promise<PdfOcrLine[] | null>
  onPage: (origIdx: number, data: OcrPageData) => void
  onProgress: (done: number, total: number) => void
  /** Optional cooperative pause before indexing and before each page render */
  beforeStep?: (signal: AbortSignal) => Promise<void>
}): Promise<AutoOcrResult> {
  if (opts.beforeStep && !opts.signal.aborted) {
    await opts.beforeStep(opts.signal)
    if (opts.signal.aborted) return { stop: 'cancelled', done: 0, total: 0, remaining: 0 }
  }
  const index = await opts.cache.get(opts.doc)
  const scanned = index.map((entry, i) => (isScannedEntry(entry) ? i : -1)).filter((i) => i >= 0)
  const remaining = new Set<number>(scanned)
  const total = scanned.length
  const finish = (stop: AutoOcrStop, done: number): AutoOcrResult => ({
    stop,
    done,
    total,
    remaining: remaining.size,
  })
  let done = 0
  let lastAnchor = -1
  let cursor = 0
  while (remaining.size > 0) {
    if (opts.signal.aborted) return finish('cancelled', done)
    if (opts.beforeStep) {
      await opts.beforeStep(opts.signal)
      if (opts.signal.aborted) return finish('cancelled', done)
    }
    const cur = opts.fromPage()
    if (cur !== lastAnchor) {
      lastAnchor = cur
      cursor = cur
    }
    const origIdx = pickNextScanned(scanned, remaining, cursor)
    if (origIdx === undefined) break
    cursor = origIdx + 1
    opts.onProgress(done, total)
    // one geometry snapshot for render and box conversion: a rotation between
    // the two awaits must not remap boxes through different axes
    const geom = opts.geom(origIdx)
    const image = await opts.render(opts.doc, origIdx, geom)
    // a cancel after the render must not pay for the engine call
    if (opts.signal.aborted) return finish('cancelled', done)
    if (!image || (typeof image !== 'string' && image.byteLength === 0)) {
      remaining.delete(origIdx)
      continue // no bitmap; the next page may still render
    }
    let lines: PdfOcrLine[] | null
    try {
      lines = await opts.ocrPage(image)
    } catch {
      remaining.delete(origIdx)
      continue // this page failed; the rest may still recognize
    }
    if (lines === null) return finish('noEngine', done)
    // an engine call already in flight is kept: the work is paid for
    const data = buildOcrPageData(lines, geom)
    if (data) {
      opts.onPage(origIdx, data)
      done += 1
    }
    remaining.delete(origIdx)
  }
  return finish('complete', done)
}

export interface OcrTextLayerProps {
  data: OcrPageData
  geom: PageGeom
  scale: number
  /** Scan patches covering erased/moved words on this page; filtered here so
      callers keep `data` referentially stable for React.memo */
  covers?: readonly [number, number, number, number][]
}

function sameGeom(a: PageGeom, b: PageGeom): boolean {
  return (
    a.pw === b.pw &&
    a.ph === b.ph &&
    a.rot === b.rot &&
    (a.x0 ?? 0) === (b.x0 ?? 0) &&
    (a.y0 ?? 0) === (b.y0 ?? 0) &&
    (a.userUnit ?? 1) === (b.userUnit ?? 1)
  )
}

/** Transparent selectable overlay; spans are re-projected through the live geometry,
    so zoom and unsaved rotations need no re-recognition. Memoized so unrelated
    App re-renders (e.g. offscreen OCR page completions) do not re-render visible spans. */
export const OcrTextLayer = memo(
  function OcrTextLayer({ data, geom, scale, covers }: OcrTextLayerProps): ReactElement {
    const words =
      covers && covers.length > 0
        ? data.words.filter((w) => !coveredByScanPatch(w.rect, covers))
        : data.words
    return (
      <div className="pdf-ocr-layer">
        {words.map((w, i) => {
          const box = pdfRectToCss(geom, w.rect, scale)
          const fontPx = Math.max(box.height, 1)
          const measured = measurePt(w.text, fontPx, 'sans-serif')
          return (
            <span
              key={i}
              style={{
                left: box.left,
                top: box.top,
                fontSize: fontPx,
                transform: `scaleX(${measured > 0 ? box.width / measured : 1})`,
              }}
            >
              {w.text}
              {w.spaceAfter ? ' ' : ''}
            </span>
          )
        })}
      </div>
    )
  },
  (prev, next) =>
    prev.data === next.data &&
    prev.covers === next.covers &&
    prev.scale === next.scale &&
    sameGeom(prev.geom, next.geom),
)
