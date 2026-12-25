/**
 * The PC editor itself (App.tsx) mounted in jsdom over a real PDF. Opening and drawing go
 * through PDF.js; saving and reading annotations run the main process's own code on the bytes
 * held here. Only the IPC between them, the browser's layout and its canvas are stand-ins.
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { applySaveRequest } from '../../src/main/save-pdf'
import { readEditableAnnots } from '../../src/main/read-editable-annots'
import { LocaleProvider } from '../../src/renderer/i18n/locale'
import type { SavePdfRequest, SavePdfResult } from '../../src/shared/ipc'

// jsdom brings a Uint8Array of its own, and pdf-lib then takes a Node Buffer for text
globalThis.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor as Uint8ArrayConstructor

export interface PdfApp {
  /** The file on "disk" */
  bytes(): Uint8Array
  saves: SavePdfRequest[]
  /** What the editor last said about unsaved changes */
  dirty(): boolean
  /** Hold the next save's answer until the returned function runs */
  holdSave(): () => void
  /** Main process events the editor listens to, by API name */
  emit(name: string, ...args: unknown[]): void
  /** Override an API function */
  api: Record<string, unknown>
  /** Wait until `ready` answers something */
  until<T>(ready: () => T | Promise<T>, what?: string): Promise<T>
  /** Let running promises and timers finish */
  idle(ms?: number): Promise<void>
  close(): void
}

const visible = new Map<Element, (seen: boolean) => void>()

/** Scroll an element into or out of view, as the editor's IntersectionObserver tells it */
export function scrollTo(el: Element, seen: boolean): void {
  act(() => visible.get(el)?.(seen))
}

class FakeIntersectionObserver {
  constructor(private readonly tell: IntersectionObserverCallback) {}
  observe(el: Element) {
    const say = (isIntersecting: boolean) =>
      this.tell(
        [{ target: el, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 }] as never,
        this as never,
      )
    visible.set(el, say)
    queueMicrotask(() => say(true))
  }
  unobserve(el: Element) {
    visible.delete(el)
  }
  disconnect() {}
  takeRecords() {
    return []
  }
}

/** A canvas that takes every call and draws nothing; text is half its size wide */
function fakeContext(canvas: HTMLCanvasElement): unknown {
  const own: Record<string | symbol, unknown> = {
    canvas,
    measureText(this: { font?: string }, s: string) {
      return {
        width:
          [...s].length *
          0.5 *
          Number.parseFloat(/([\d.]+)px/.exec(own.font as string)?.[1] ?? '10'),
      }
    },
    getTransform: () => new DOMMatrix(),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
  }
  return new Proxy(own, {
    get: (target, name) => (name in target ? target[name] : () => undefined),
  })
}

export async function openPdfApp(start: Uint8Array): Promise<PdfApp> {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // PDF.js asks this for its worker before it loads one by address
  const g = globalThis as Record<string, unknown>
  g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)
  g.IntersectionObserver = FakeIntersectionObserver
  g.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return fakeContext(this)
  } as never
  HTMLCanvasElement.prototype.toBlob = (done) => done(null)
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA=='
  // jsdom lays nothing out: a window about as wide as a page
  for (const side of ['clientWidth', 'clientHeight'])
    Object.defineProperty(HTMLElement.prototype, side, { configurable: true, get: () => 700 })
  HTMLElement.prototype.scrollTo ??= (() => {}) as never
  HTMLElement.prototype.scrollIntoView ??= () => {}

  let file = start
  let dirty = false
  let held: Promise<void> | null = null
  const saves: SavePdfRequest[] = []
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const api: Record<string, unknown> = {
    consumePending: async () => '/doc.pdf',
    readFile: async () => file.slice().buffer,
    readFileChunk: async (_path: string, from: number, to: number) => ({
      data: file.slice(from, to),
      fileSize: file.length,
    }),
    listStaticFormFills: async () => [],
    listDigitalSignatures: async () => [],
    setDirty: (v: boolean) => void (dirty = v),
    canDrawText: async (text: string) => !text.includes('\u{1F600}'),
    save: async (request: SavePdfRequest): Promise<SavePdfResult> => {
      saves.push(request)
      const { bytes, ...result } = await applySaveRequest(file, request)
      if (held) await held
      if (!request.targetPath) file = bytes
      return { ok: true, ...result } as SavePdfResult
    },
    // the grouped parts of the API, off as in a view without them
    ...{ printLayout: undefined, subscription: undefined, structure: undefined },
    ...{ store: undefined, aiJob: undefined },
    savedAnnots: async ({ pages }: { pages: number[] }) => readEditableAnnots(file, pages),
  }
  window.pdfApi = new Proxy(api, {
    get(target, name: string) {
      if (name in target) return target[name]
      if (/^on[A-Z]/.test(name))
        return (listener: (...args: unknown[]) => void) => {
          const set = listeners.get(name) ?? new Set()
          listeners.set(name, set.add(listener))
          return () => set.delete(listener)
        }
      return async () => undefined
    },
  }) as never

  const { default: App } = await import('../../src/renderer/App')
  const host = document.createElement('div')
  document.body.appendChild(host)
  let root: Root
  act(() => {
    root = createRoot(host)
    root.render(createElement(LocaleProvider, { initial: 'en', children: createElement(App) }))
  })
  const idle = async (ms = 0) =>
    act(async () => {
      await new Promise((done) => setTimeout(done, ms))
    })
  const until = async <T>(ready: () => T | Promise<T>, what = 'the editor') => {
    for (let i = 0; i < 300; i++) {
      const got = await ready()
      if (got) return got
      await idle(10)
    }
    throw new Error(`waited too long for ${what}: ${document.body.textContent?.slice(0, 600)}`)
  }
  await until(() => document.querySelector('svg.pdf-ink-layer'), 'the first page')
  return {
    bytes: () => file,
    saves,
    dirty: () => dirty,
    holdSave: () => {
      let release = () => {}
      held = new Promise((done) => {
        release = () => {
          held = null
          done()
        }
      })
      return release
    },
    emit: (name, ...args) =>
      act(() => {
        for (const listener of [...(listeners.get(name) ?? [])]) listener(...args)
      }),
    api,
    until,
    idle,
    close: () => {
      act(() => root.unmount())
      host.remove()
    },
  }
}
