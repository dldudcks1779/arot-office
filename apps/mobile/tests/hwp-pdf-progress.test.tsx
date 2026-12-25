// Making a PDF from a Hangul document reports each finished page, so the app can show
// "PDF 만드는 중… 12/40쪽". The pages and the PDF bytes stay the same with or without a listener.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'

const plugin = vi.hoisted(() => ({
  /** Pages handed out per printPages call. */
  batchSize: 2,
  pageCount: 5,
  calls: [] as number[],
  /** Page count reported from the second call on (null: unchanged). */
  changeTo: null as number | null,
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const frame = document.createElement('iframe')
    container.appendChild(frame)
    const text = async () => new TextEncoder().encode('DOC')
    return {
      element: frame,
      chrome: { set: async () => {} },
      commands: { execute: async () => {}, context: async () => ({ passwordProtected: false }) },
      plugins: {
        load: async () => {},
        invoke: async (_id: string, method: string, args: unknown[]) => {
          if (method !== 'printPages') return null
          const from = args[0] as number
          plugin.calls.push(from)
          const count =
            plugin.calls.length > 1 && plugin.changeTo !== null ? plugin.changeTo : plugin.pageCount
          const to = Math.min(count, from + plugin.batchSize)
          const pages = []
          for (let i = from; i < to; i++)
            pages.push({ svg: `<svg>${i}</svg>`, width: 10, height: 20 })
          return { pageCount: count, from, pages }
        },
      },
      loadFile: async () => {},
      exportHwp: text,
      exportHwpx: text,
      exportHwpVerify: async () => ({ pageCountBefore: 1, pageCountAfter: 1, recovered: true }),
      notifySaved: async () => {},
      destroy: () => frame.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async () => ({ free: () => {} }),
  releaseRhwpEngine: () => {},
}))
vi.mock('../src/renderer/editors/shared/pdfExport', () => ({
  renderSvgPageToJpeg: async (svg: string, width: number, height: number) => ({
    bytes: new TextEncoder().encode(svg),
    mime: 'image/jpeg' as const,
    widthPt: width,
    heightPt: height,
  }),
  assembleImagesToPdf: async (pages: Array<{ bytes: Uint8Array }>) =>
    new TextEncoder().encode(pages.map((p) => new TextDecoder().decode(p.bytes)).join('|')),
}))

import type { EditorDocument } from '../src/renderer/editors/editorKind'
import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import { MobileLocaleProvider } from '../src/renderer/i18n'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const settle = () =>
  act(async () => {
    for (let i = 0; i < 15; i++) await new Promise((r) => setTimeout(r, 0))
  })

const session: MobileDocSession = {
  sessionId: 's',
  docKey: 'k',
  name: 'sample.hwpx',
  ext: 'hwpx',
  format: 'hwpx',
  writable: true,
  ephemeral: false,
}

async function open() {
  const client = {
    readFileBytes: vi.fn(async () => ({ bytesBase64: btoa('DISK') })),
    hwpNewTabs: vi.fn(async (): Promise<unknown[]> => []),
    recoveryWrite: vi.fn(async () => ({ ok: true })),
    recoveryRead: vi.fn(async () => ''),
    recoveryDiscard: vi.fn(async () => ({ ok: true })),
  }
  const opened = await hwpEditorKind.open({
    session,
    client: client as unknown as MobileClient,
    isUntitled: false,
  })
  const toasts: string[] = []
  const noop = () => {}
  const doc: EditorDocument = opened.start({
    client: client as unknown as MobileClient,
    markDirty: noop,
    updateSession: noop,
    setNotice: noop,
    showToast: (input) => void toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: noop,
    refreshHome: async () => {},
    openSession: async () => {},
    reopen: async () => {},
    translate: (name) => name,
    windowClass: () => 'compact',
  })
  const Workspace = doc.Workspace
  act(() =>
    root.render(
      <MobileLocaleProvider lang="en">
        <Workspace
          frame={{
            docTitle: 'sample.hwpx',
            docFormat: 'hwpx',
            saveState: 'saved',
            mode: 'edit',
            canEdit: true,
            aiEnabled: false,
            aiPanelContent: null,
            onBack: noop,
            onEnterEdit: noop,
            onDone: noop,
            onExitEdit: noop,
            onSave: noop,
            onShare: noop,
            onOpenBackups: noop,
          }}
          mode="edit"
          canEdit
          lang="en"
          theme="light"
        />
      </MobileLocaleProvider>,
    ),
  )
  await settle()
  const state = {
    session,
    dirty: false,
    isUntitled: false,
    encrypted: false,
    distribution: false,
  } as Parameters<NonNullable<EditorDocument['exportPdf']>>[0]
  return { doc, state, toasts }
}

const decode = (result: unknown) =>
  new TextDecoder().decode((result as { bytes: Uint8Array }).bytes)
const allPages = '<svg>0</svg>|<svg>1</svg>|<svg>2</svg>|<svg>3</svg>|<svg>4</svg>'

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  plugin.batchSize = 2
  plugin.pageCount = 5
  plugin.calls = []
  plugin.changeTo = null
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('HWP PDF export progress', () => {
  it('reports each made page with the document total across several batches', async () => {
    const it = await open()
    const progress: Array<[number, number]> = []
    const result = await it.doc.exportPdf!(it.state, 'share', {
      onProgress: (done, total) => void progress.push([done, total]),
    })
    expect(plugin.calls).toEqual([0, 2, 4])
    expect(progress).toEqual([
      [1, 5],
      [2, 5],
      [3, 5],
      [4, 5],
      [5, 5],
    ])
    expect(decode(result)).toBe(allPages)
    expect((result as { fileName: string }).fileName).toBe('sample.hwpx')
  })

  it('makes the same PDF without a listener', async () => {
    const it = await open()
    const result = await it.doc.exportPdf!(it.state, 'print')
    expect(plugin.calls).toEqual([0, 2, 4])
    expect(decode(result)).toBe(allPages)
  })

  it('still stops when the document changes while printing', async () => {
    plugin.changeTo = 7
    const it = await open()
    const progress: number[] = []
    await expect(
      it.doc.exportPdf!(it.state, 'share', { onProgress: (done) => void progress.push(done) }),
    ).rejects.toThrow('the document changed while printing')
    expect(progress).toEqual([1, 2])
  })

  it('refuses a protected document without reporting progress', async () => {
    const it = await open()
    const onProgress = vi.fn()
    const result = await it.doc.exportPdf!({ ...it.state, encrypted: true }, 'share', {
      onProgress,
    })
    expect(result).toBeNull()
    expect(onProgress).not.toHaveBeenCalled()
    expect(plugin.calls).toEqual([])
    expect(it.toasts).toEqual(['homePrintProtected'])
  })
})
