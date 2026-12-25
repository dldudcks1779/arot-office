// What the page preview tests stand on: the real PDF workspace with the sizes jsdom does not have,
// PDF.js renders answered by a stand-in that records them, and 2D canvases that write down what is
// drawn on them.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { expect, vi } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { EditorHost } from '../../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine } from '../../src/renderer/editors/pdf/engine'
import { setEngineAssetLoader } from '../../src/renderer/editors/pdf/engine/assets'
import { createInThreadPdfEngine } from '../../src/renderer/editors/pdf/engine/inThread'
import type { PdfOpenedDocument } from '../../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../../src/renderer/i18n'
import { translateMobile, type MobileStringKey } from '../../src/renderer/i18n/strings'
import { BackStackProvider } from '../../src/renderer/shell/backStack'

const mobileRequire = createRequire(join(resolve(__dirname, '../..'), 'package.json'))
export const ko = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

/** Widths the stylesheet gives (`--m-start-panel-w`, `--m-panel-w`), and the views' height. */
export const PANEL_W = 160
const AI_W = 360
export const VIEW_H = 700
export const ROW_H = 220

// ── PDF.js renders ──────────────────────────────────────────────────────────

export interface Render {
  readonly page: number
  readonly canvas: HTMLCanvasElement
  readonly width: number
  readonly rotation: number
  readonly offsetX: number
  /** Annotations kept out of this render. */
  readonly hidden: string[]
  /** Previews are far narrower than a page of the viewer. */
  readonly thumb: boolean
  cancelled: boolean
  done: boolean
}

export const drawn = {
  renders: [] as Render[],
  /** Renders wait for `finish()` while on. */
  hold: false,
  waiting: [] as (() => void)[],
}
export const finish = () => act(() => drawn.waiting.splice(0).forEach((done) => done()))
export const thumbs = () => drawn.renders.filter((r) => r.thumb)

/** Answers the renders of `model`: each asks `onContinue` first, as PDF.js does, then is done. */
function recordRenders(model: PdfOpenedDocument) {
  const { proxy } = model
  const getPage = proxy.getPage.bind(proxy)
  const storage = proxy.annotationStorage as unknown as {
    serializable: { map: Map<string, unknown> | null }
  }
  const renderOf = (page: number) => (request: Record<string, unknown>) => {
    const view = request.viewport as Record<string, number>
    const render: Render = {
      page,
      canvas: request.canvas as HTMLCanvasElement,
      width: view.width!,
      rotation: view.rotation!,
      offsetX: view.offsetX ?? 0,
      hidden: [...(storage.serializable.map?.keys() ?? [])].sort(),
      thumb: view.width! < 250,
      cancelled: false,
      done: false,
    }
    drawn.renders.push(render)
    let settle = () => {}
    let fail = (_: Error) => {}
    const promise = new Promise<void>((ok, no) => {
      settle = () => {
        render.done = true
        ok()
      }
      fail = no
    })
    const task = {
      promise,
      onContinue: null as ((goOn: () => void) => void) | null,
      cancel: () => {
        render.cancelled = true
        fail(new Error('cancelled'))
      },
    }
    const paint = () => {
      if (drawn.hold) drawn.waiting.push(settle)
      else settle()
    }
    queueMicrotask(() => (task.onContinue ? task.onContinue(paint) : paint()))
    return task
  }
  vi.spyOn(proxy, 'getPage').mockImplementation(async (n: number) => {
    const page = await getPage(n)
    return new Proxy(page, {
      get(target, key) {
        if (key === 'render') return renderOf(n - 1)
        const value: unknown = Reflect.get(target, key, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  })
}

// ── canvases ────────────────────────────────────────────────────────────────

export interface Call {
  readonly op: string
  readonly args: readonly unknown[]
  readonly fill: unknown
  readonly stroke: unknown
  readonly blend: unknown
}
let calls = new WeakMap<HTMLCanvasElement, Call[]>()

/** A 2D context that writes down what is drawn, with the colors of the moment. */
function recorder(canvas: HTMLCanvasElement) {
  const log: Call[] = []
  calls.set(canvas, log)
  const state: Record<string, unknown> = {}
  return new Proxy(state, {
    get(_target, key: string) {
      if (key === 'canvas') return canvas
      if (key === 'measureText') return (s: string) => ({ width: s.length * 6 })
      if (key in state) return state[key]
      return (...args: unknown[]) => {
        log.push({
          op: key,
          args,
          fill: state.fillStyle,
          stroke: state.strokeStyle,
          blend: state.globalCompositeOperation,
        })
      }
    },
    set(_target, key: string, value) {
      state[key] = value
      return true
    },
  })
}

/** What was painted on the canvas that shows the preview of an original page. */
export const painted = (page: number): Call[] => {
  const canvas = document.querySelector<HTMLCanvasElement>(
    `.m-pdf-thumb[data-page="${page}"] canvas`,
  )
  return canvas ? (calls.get(canvas) ?? []) : []
}
export const ops = (page: number, op: string) => painted(page).filter((c) => c.op === op)

// ── the screen ──────────────────────────────────────────────────────────────

export const q = (testId: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
export const panel = () => q('start-panel')
export const toggle = () => q('pdf-page-panel-toggle')!
export const cells = () => [...document.querySelectorAll<HTMLElement>('.ds-thumb-cell')]
export const cell = (at: number) =>
  document.querySelector<HTMLElement>(`.ds-thumb-cell[data-index="${at}"]`)
export const cellPages = () =>
  [...document.querySelectorAll<HTMLElement>('.m-pdf-thumb')].map((el) => Number(el.dataset.page))
export const currentCell = () =>
  [...document.querySelectorAll<HTMLElement>('.ds-thumb-cell[aria-current="page"]')].map((el) =>
    Number(el.dataset.index),
  )
export const shownThumbs = () => document.querySelectorAll('.m-pdf-thumb[data-drawn]').length
export const allDrawn = () => until(() => shownThumbs() === cells().length, 'the cells are drawn')

export const scrollEl = () => q('pdf-scroll')!
const pageBox = (page: number) =>
  document.querySelector<HTMLElement>(`.m-pdf-page[data-page="${page}"]`)
const pageStyle = (page: number) => pageBox(page)!.style
/** Also of a page far from the view, which has no box: the pages are of one size there. */
export function pageTop(page: number): number {
  if (pageBox(page)) return parseFloat(pageStyle(page).top)
  const first = document.querySelector<HTMLElement>('.m-pdf-page')!
  const from = Number(first.dataset.page)
  return parseFloat(first.style.top) + (page - from) * (parseFloat(first.style.height) + 8)
}
export const pageWidth = (page: number) => parseFloat(pageStyle(page).width)
export const pageHeight = (page: number) => parseFloat(pageStyle(page).height)

const observers = new Set<() => void>()
/** The browser tells everybody whose box may have changed. */
export const relayout = () => act(() => [...observers].forEach((tell) => tell()))

export function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
}
/** The window gets another width (a turned tablet, a split screen). */
export async function resizeTo(width: number) {
  setWidth(width)
  act(() => void window.dispatchEvent(new Event('resize')))
  relayout()
  await rest()
}

function sizeOf(el: Element): { width: number; height: number } {
  const beside = (panel() ? PANEL_W : 0) + (q('tablet-ai-dock') ? AI_W : 0)
  if (el.classList.contains('m-pdf-scroll')) {
    return { width: window.innerWidth - beside, height: VIEW_H }
  }
  // the handwriting row, with its edges and [⋯] beside the tools
  if (el.classList.contains('m-pdf-ink-dock')) {
    return { width: window.innerWidth - beside, height: 64 }
  }
  if (el.matches('.m-pdf-ink-dock .ds-edit-bar-scroll')) {
    return { width: window.innerWidth - beside - 84, height: 64 }
  }
  if (el.matches('.m-pdf-page-panel, .mobile-sheet-body')) return { width: PANEL_W, height: VIEW_H }
  return { width: 0, height: 0 }
}

function fakeLayout() {
  const html = HTMLElement.prototype
  vi.spyOn(html, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return sizeOf(this).width
  })
  vi.spyOn(html, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return sizeOf(this).height
  })
  vi.spyOn(html, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('ds-thumb-item') ? ROW_H : 0
  })
  const tops = new WeakMap<Element, number>()
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    return tops.get(this) ?? 0
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (
    this: Element,
    value: number,
  ) {
    // as a browser: no further than the pages reach
    const pages = this.querySelector<HTMLElement>(':scope > .m-pdf-pages')
    const end = pages ? Math.max(0, parseFloat(pages.style.height) - VIEW_H) : Infinity
    tops.set(this, Math.max(0, Math.min(value, end)))
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const list = this.classList.contains('ds-thumb-grid')
      ? this.closest('.m-pdf-page-panel, .mobile-sheet-body')
      : null
    const top = list ? -list.scrollTop : 0
    return { x: 0, y: top, left: 0, right: 0, top, bottom: top, width: 0, height: 0 } as DOMRect
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly tell: () => void
      constructor(callback: (entries: readonly unknown[]) => void) {
        this.tell = () => callback([])
      }
      observe() {
        observers.add(this.tell)
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.tell)
      }
    },
  )
}

export const scrollTo = (el: HTMLElement, top: number) =>
  act(() => {
    el.scrollTop = top
    el.dispatchEvent(new Event('scroll'))
  })

/** Lets timers and promises run for `ms`. */
export const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
export async function rest(ms = 60) {
  for (let i = 0; i < 4; i++) await wait(ms / 4)
}
export async function until(ready: () => boolean, what: string) {
  for (let i = 0; i < 400 && !ready(); i++) await wait(10)
  expect(ready(), what).toBe(true)
}

export const click = (el: HTMLElement | null) => act(() => el!.click())

export function pointer(el: Element, type: string, init: PointerEventInit) {
  act(() => {
    el.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, ...init }),
    )
  })
}
export interface Finger {
  /** What it came down on. */
  readonly on: Element
  readonly x?: number
  readonly y?: number
}
/**
 * A touch event on `el`; `fingers` are all the ones on the screen, as a browser lists them, and
 * `lifted` is the last of them, gone with this event.
 */
export function touch(
  el: Element,
  type: string,
  fingers: readonly Finger[],
  lifted?: Finger,
): Event {
  const all = [...fingers, ...(lifted ? [lifted] : [])].map(({ on, x = 0, y = 0 }, identifier) => ({
    identifier,
    target: on,
    clientX: x,
    clientY: y,
  }))
  const touches = all.slice(0, fingers.length)
  const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    touches,
    targetTouches: touches.filter((t) => t.target === el),
    changedTouches: (lifted ? all.slice(-1) : touches).filter((t) => t.target === el),
  })
  act(() => void el.dispatchEvent(e))
  return e
}

/** A press and lift with the click the browser makes of it. */
export function tap(el: Element, pointerType: string, pointerId = 21) {
  pointer(el, 'pointerdown', { pointerType, pointerId, buttons: 1 })
  pointer(el, 'pointerup', { pointerType, pointerId })
  act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })))
}

/** Presses a bar entry of the handwriting row. */
export const pressTool = (testId: string) => click(q(testId)!.closest('button') ?? q(testId))
/** The writing surface of a page with the ballpoint on. */
export const penOn = (page: number) => {
  pressTool('pdf-ink-preset-2')
  return q(`pdf-ink-write-layer-${page}`)!
}
export const stroke = (el: Element, points: [number, number][], pointerId = 7) => {
  const at = ([clientX, clientY]: [number, number], buttons = 1): PointerEventInit => ({
    pointerType: 'pen',
    pointerId,
    clientX,
    clientY,
    pressure: 0.5,
    buttons,
  })
  pointer(el, 'pointerdown', at(points[0]!))
  for (const p of points.slice(1)) pointer(el, 'pointermove', at(p))
  pointer(el, 'pointerup', at(points.at(-1)!, 0))
}

// ── files and the workspace ─────────────────────────────────────────────────

/** `count` pages of 400 × 500. */
export async function pdf(count: number, build?: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < count; i++) {
    doc.addPage([400, 500]).drawText(`Page ${i + 1}`, { x: 40, y: 400, size: 14, font })
  }
  build?.(doc)
  return doc.save({ useObjectStreams: false })
}

const session: MobileDocSession = {
  sessionId: 's1',
  docKey: 'k1',
  name: 'sample.pdf',
  ext: 'pdf',
  format: 'pdf',
  writable: true,
  ephemeral: false,
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []
const roots: { root: Root; host: HTMLElement }[] = []

export async function open(bytes: Uint8Array, over: Partial<PdfOpenedDocument> = {}) {
  const saved: Uint8Array[] = []
  const client = {
    saveFileBytes: async (_id: string, b64: string) => {
      saved.push(new Uint8Array(Buffer.from(b64, 'base64')))
      return {}
    },
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  const host: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: () => {},
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: ko,
    windowClass: () => 'compact',
  }
  const read = await openPdfModel({
    bytes,
    fileName: 'sample.pdf',
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  opened.push(read)
  recordRenders(read)
  const doc = startPdfEditDocument(
    host,
    { ...read, ...over },
    { session, unlockProbe: pcUnlockProbe, onModelReplaced: (next) => recordRenders(next) },
  )
  docs.push(doc)
  return { doc, edit: doc.editSession, saved }
}

export interface ScreenState {
  mode: 'view' | 'edit'
  ai: boolean
}

/** Shows the document and gives what a test turns: the mode and the AI panel. */
export function mount(doc: PdfEditDocument, start: Partial<ScreenState> = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const { Workspace } = doc
  const state: ScreenState = { mode: 'view', ai: false, ...start }
  const change = (next: Partial<ScreenState>) => {
    Object.assign(state, next)
    draw()
  }
  const draw = () => {
    const node: ReactNode = (
      <Workspace
        frame={{
          docTitle: 'sample.pdf',
          docFormat: 'pdf',
          saveState: 'saved',
          mode: state.mode,
          canEdit: true,
          aiEnabled: true,
          noticeBanner: null,
          onBack: () => {},
          onEnterEdit: () => change({ mode: 'edit' }),
          onDone: () => {},
          onExitEdit: () => change({ mode: 'view' }),
          onSave: () => {},
          onSaveAs: () => {},
          onShare: () => {},
          onOpenBackups: () => {},
          aiPanelContent: null,
          aiPanelOpen: state.ai,
          onAiPanelOpenChange: (ai: boolean) => change({ ai }),
        }}
        mode={state.mode}
        canEdit
        lang="ko"
        theme="light"
      />
    )
    root.render(
      <BackStackProvider>
        <MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>
      </BackStackProvider>,
    )
  }
  act(draw)
  return {
    state,
    set: (next: Partial<ScreenState>) => {
      act(() => change(next))
      relayout()
    },
    unmount: () => act(() => root.unmount()),
  }
}

export const openPanel = async () => {
  tap(toggle(), 'touch')
  relayout()
  await rest()
}

// ── before and after ────────────────────────────────────────────────────────

export function setUpOnce() {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const files: Record<string, string> = {
    'pdfium.wasm': '@embedpdf/pdfium/pdfium.wasm',
    'hb-subset.wasm': 'harfbuzzjs/hb-subset.wasm',
  }
  setEngineAssetLoader(async (asset) => {
    const file = files[asset]
    if (!file) throw new Error(`asset not used by these tests: ${asset}`)
    return new Uint8Array(readFileSync(mobileRequire.resolve(file)))
  })
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {}
}

export function tearDownOnce() {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
}

export function setUp() {
  setSharedPdfEngine(createInThreadPdfEngine())
  drawn.renders = []
  drawn.hold = false
  drawn.waiting = []
  calls = new WeakMap()
  const contexts = new WeakMap<HTMLCanvasElement, unknown>()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    if (!contexts.has(this)) contexts.set(this, recorder(this))
    return contexts.get(this)
  } as never)
  window.localStorage.clear()
  setWidth(1000)
  fakeLayout()
}

export async function tearDown() {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  await rest(20)
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  observers.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
}
