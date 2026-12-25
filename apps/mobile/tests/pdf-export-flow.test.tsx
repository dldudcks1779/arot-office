import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMobileClient,
  MobileCommandError,
  type MobileAiSettingsSnapshot,
  type MobileAppPrefs,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type {
  EditorKind,
  EditorPdfExportOptions,
  EditorPdfExportResult,
} from '../src/renderer/editors/editorKind'
import { MobileApp } from '../src/renderer/App'
import { pressNewDocument } from './helpers/homeEntry'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// [PDF로 내보내기] and [인쇄] of the More sheet: a progress overlay while the PDF is made, then a
// result sheet with [공유] [저장] (export) or the system print dialog (print).

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
  reject(err: unknown): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const PDF_BYTES = new Uint8Array(2048).fill(7)

const fake = vi.hoisted(() => ({
  encrypted: false,
  scope: undefined as 'document' | 'chapter' | 'sheet' | undefined,
  exportCalls: [] as Array<{ target: string }>,
  /** Set by a test to control when and how the export ends. */
  exportImpl: null as
    | null
    | ((
        target: 'print' | 'share',
        options?: EditorPdfExportOptions,
      ) => Promise<EditorPdfExportResult | null>),
  shares: 0,
}))

const bridge = vi.hoisted(() => ({
  sharePdfBytes: vi.fn(async (_client: unknown, _p: unknown) => {}),
  savePdfBytes: vi.fn(async (_client: unknown, _p: unknown): Promise<string> => 'picked.pdf'),
  printPdfBytes: vi.fn(async (_client: unknown, _p: unknown) => {}),
  printSessionPdf: vi.fn(async (_client: unknown, _id: string) => {}),
}))

vi.mock('@genoffice/mobile-bridge/print', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@genoffice/mobile-bridge/print')>()
  return { ...actual, ...bridge }
})

vi.mock('../src/renderer/editors/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/renderer/editors/registry')>()
  const wrap = (kind: EditorKind): EditorKind => ({
    ...kind,
    async open(request) {
      const opened = await kind.open(request)
      return {
        ...opened,
        encrypted: fake.encrypted,
        start(host) {
          const started = opened.start(host)
          return {
            ...started,
            share: async () => {
              fake.shares += 1
            },
            exportPdfScope: fake.scope,
            exportPdf: (_doc, target, options) => {
              fake.exportCalls.push({ target })
              return fake.exportImpl
                ? fake.exportImpl(target, options)
                : Promise.resolve({ kind: 'bytes', bytes: PDF_BYTES, fileName: 'Untitled.md' })
            },
          }
        },
      }
    },
  })
  return {
    ...actual,
    findEditorKind: (format: Parameters<typeof actual.findEditorKind>[0]) => {
      const kind = actual.findEditorKind(format)
      return kind ? wrap(kind) : null
    },
  }
})

function makeClient() {
  let prefs: MobileAppPrefs = {
    lang: 'ko',
    theme: 'system',
    hwpDefaultFormat: 'hwp',
    aiEnabled: true,
  }
  const aiSettings: MobileAiSettingsSnapshot = {
    selectedProvider: 'auto',
    modelByProvider: {},
    configuredProviders: {},
    chatgptVisible: false,
    subscriptionNoticeVersion: 0,
  }
  let untitled = 0
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      switch (command) {
        case 'mobile_get_app_prefs':
          return prefs as T
        case 'mobile_set_app_prefs':
          prefs = { ...prefs, ...(args as Partial<MobileAppPrefs>) }
          return prefs as T
        case 'mobile_get_ai_settings':
        case 'mobile_set_ai_settings':
          return aiSettings as T
        case 'mobile_chatgpt_status':
          return { state: 'hidden' } as T
        case 'mobile_list_recent_docs':
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
          return [] as T
        case 'mobile_consume_pending_open_intent':
          return null as T
        case 'mobile_create_untitled_session':
          untitled += 1
          return {
            sessionId: `untitled-${untitled}`,
            docKey: `untitled-key-${untitled}`,
            name: 'Untitled.md',
            ext: 'md',
            format: 'md',
            writable: false,
            ephemeral: false,
          } as T
        default:
          return { ok: true } as T
      }
    },
    async listen() {
      return () => {}
    },
  }
  return createMobileClient(transport)
}

const mounts: Array<{ div: HTMLElement; root: Root }> = []
const originalWidth = window.innerWidth
const settle = () => new Promise((r) => setTimeout(r, 30))

beforeEach(() => {
  Object.assign(fake, {
    encrypted: false,
    scope: undefined,
    exportCalls: [],
    exportImpl: null,
    shares: 0,
  })
  bridge.sharePdfBytes.mockReset().mockImplementation(async () => {})
  bridge.savePdfBytes.mockReset().mockImplementation(async () => 'picked.pdf')
  bridge.printPdfBytes.mockReset().mockImplementation(async () => {})
  bridge.printSessionPdf.mockReset().mockImplementation(async () => {})
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(async () => {
  await act(async () => {
    for (const { div, root } of mounts.splice(0)) {
      root.unmount()
      div.remove()
    }
  })
  Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true })
})

async function renderApp(): Promise<HTMLElement> {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  mounts.push({ div, root })
  await act(async () => {
    root.render(<MobileApp client={makeClient()} />)
    await settle()
  })
  return div
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
    await settle()
  })
}

const q = (div: HTMLElement, id: string) => div.querySelector(`[data-testid="${id}"]`)

async function openDocument(): Promise<HTMLElement> {
  const div = await renderApp()
  await pressNewDocument(div, 'md', click)
  expect(q(div, 'editor-header')).not.toBeNull()
  return div
}

async function chooseExport(div: HTMLElement) {
  await click(q(div, 'editor-more-btn'))
  await click(q(div, 'editor-export-pdf-btn'))
}

async function choosePrint(div: HTMLElement) {
  await click(q(div, 'editor-more-btn'))
  await click(q(div, 'editor-print-btn'))
}

const toastText = (div: HTMLElement) => q(div, 'mobile-toast')?.textContent ?? ''

describe('PDF export from the More sheet', () => {
  it('names the row by its scope', async () => {
    const div = await openDocument()
    await click(q(div, 'editor-more-btn'))
    expect(q(div, 'editor-export-pdf-btn')?.textContent).toContain('PDF로 내보내기')
    expect(q(div, 'editor-share-pdf-btn')).toBeNull()
    expect(q(div, 'editor-print-btn')).not.toBeNull()
  })

  it('covers the screen while the PDF is made, with pages done when they are known', async () => {
    const made = deferred<EditorPdfExportResult | null>()
    let progress: EditorPdfExportOptions['onProgress']
    fake.exportImpl = (_target, options) => {
      progress = options?.onProgress
      return made.promise
    }
    const div = await openDocument()
    await chooseExport(div)
    const overlay = q(div, 'pdf-export-progress')
    expect(overlay).not.toBeNull()
    expect(overlay?.getAttribute('aria-modal')).toBe('true')
    expect(overlay?.textContent).toContain('PDF 만드는 중…')
    expect(overlay?.textContent).not.toContain('쪽')
    // the More sheet closed
    expect(q(div, 'editor-more-sheet')).toBeNull()

    await act(async () => {
      progress?.(12, 40)
      await settle()
    })
    expect(q(div, 'pdf-export-progress')?.textContent).toContain('12/40쪽')

    await act(async () => {
      made.resolve({ kind: 'bytes', bytes: PDF_BYTES, fileName: 'Untitled.md' })
      await settle()
    })
    expect(q(div, 'pdf-export-progress')).toBeNull()
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
  })

  it('does nothing on Back while the PDF is made', async () => {
    const made = deferred<EditorPdfExportResult | null>()
    fake.exportImpl = () => made.promise
    const div = await openDocument()
    const modeText = q(div, 'editor-mode-toggle')?.textContent
    await chooseExport(div)
    await act(async () => {
      window.dispatchEvent(new PopStateEvent('popstate'))
      await settle()
    })
    expect(q(div, 'pdf-export-progress')).not.toBeNull()
    expect(q(div, 'editor-header')).not.toBeNull()
    expect(q(div, 'editor-mode-toggle')?.textContent).toBe(modeText)
    await act(async () => {
      made.resolve(null)
      await settle()
    })
    expect(q(div, 'pdf-export-progress')).toBeNull()
  })

  it('shows the PDF name, its size and the notice in the result sheet', async () => {
    fake.exportImpl = async () => ({
      kind: 'bytes',
      bytes: PDF_BYTES,
      fileName: 'Untitled.md',
      noticeKey: 'homePdfMissingGlyphs',
    })
    const div = await openDocument()
    await chooseExport(div)
    const sheet = q(div, 'pdf-export-result-sheet')!
    expect(sheet.textContent).toContain('Untitled.pdf')
    expect(sheet.textContent).toMatch(/2(\.0)?\s*KB/i)
    expect(sheet.textContent).toContain('일부 글자는 내장 글꼴로 그릴 수 없어')
    // the notice is in the sheet, not a toast
    expect(toastText(div)).not.toContain('일부 글자는')
  })

  it('shares the bytes and keeps the sheet open', async () => {
    const div = await openDocument()
    await chooseExport(div)
    await click(q(div, 'pdf-export-share'))
    expect(bridge.sharePdfBytes).toHaveBeenCalledTimes(1)
    const params = bridge.sharePdfBytes.mock.calls[0]![1] as {
      sessionId: string
      bytes: Uint8Array
      suggestedName: string
    }
    expect(params.bytes).toBe(PDF_BYTES)
    expect(params.sessionId).toBe('untitled-1')
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
  })

  it('saves the bytes, tells the picked name and keeps the sheet open', async () => {
    bridge.savePdfBytes.mockImplementation(async () => '보고서.pdf')
    const div = await openDocument()
    await chooseExport(div)
    await click(q(div, 'pdf-export-save'))
    expect(bridge.savePdfBytes).toHaveBeenCalledTimes(1)
    expect((bridge.savePdfBytes.mock.calls[0]![1] as { bytes: Uint8Array }).bytes).toBe(PDF_BYTES)
    expect(toastText(div)).toContain('저장했어요: 보고서.pdf')
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
  })

  it('says nothing when saving is cancelled', async () => {
    bridge.savePdfBytes.mockImplementation(async () => {
      throw new MobileCommandError({ code: 'USER_CANCELLED', messageKey: 'mobile.fs.cancelled' })
    })
    const div = await openDocument()
    await chooseExport(div)
    await click(q(div, 'pdf-export-save'))
    expect(q(div, 'mobile-toast')).toBeNull()
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
  })

  it('disables both buttons while one is under way', async () => {
    const sending = deferred<void>()
    bridge.sharePdfBytes.mockImplementation(() => sending.promise)
    const div = await openDocument()
    await chooseExport(div)
    await click(q(div, 'pdf-export-share'))
    expect((q(div, 'pdf-export-share') as HTMLButtonElement).disabled).toBe(true)
    expect((q(div, 'pdf-export-save') as HTMLButtonElement).disabled).toBe(true)
    await act(async () => {
      sending.resolve()
      await settle()
    })
    expect((q(div, 'pdf-export-share') as HTMLButtonElement).disabled).toBe(false)
    expect((q(div, 'pdf-export-save') as HTMLButtonElement).disabled).toBe(false)
  })

  it('keeps the sheet and tells why when sharing or saving fails', async () => {
    bridge.sharePdfBytes.mockImplementation(async () => {
      throw new MobileCommandError({ code: 'INTERNAL_ERROR', messageKey: 'mobile.print.tooLarge' })
    })
    bridge.savePdfBytes.mockImplementation(async () => {
      throw new MobileCommandError({ code: 'INTERNAL_ERROR', messageKey: 'mobile.fs.writeFailed' })
    })
    const div = await openDocument()
    await chooseExport(div)
    await click(q(div, 'pdf-export-share'))
    expect(toastText(div)).toContain('PDF가 너무 커서')
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
    await click(q(div, 'pdf-export-save'))
    expect(toastText(div)).toContain('PDF를 저장하지 못했어요.')
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
  })

  it('tells when the PDF cannot be made', async () => {
    fake.exportImpl = async () => {
      throw new Error('engine failed')
    }
    const div = await openDocument()
    await chooseExport(div)
    expect(q(div, 'pdf-export-progress')).toBeNull()
    expect(q(div, 'pdf-export-result-sheet')).toBeNull()
    expect(toastText(div)).toContain('PDF를 만들지 못했어요.')
  })

  it('drops the PDF when the sheet closes: the next export makes it again', async () => {
    const div = await openDocument()
    await chooseExport(div)
    const sheet = q(div, 'pdf-export-result-sheet')!
    await click(sheet.querySelector('.mobile-sheet-header button'))
    expect(q(div, 'pdf-export-result-sheet')).toBeNull()
    await chooseExport(div)
    expect(fake.exportCalls).toHaveLength(2)
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
  })

  it('closes the sheet when the document closes', async () => {
    const div = await openDocument()
    await chooseExport(div)
    expect(q(div, 'pdf-export-result-sheet')).not.toBeNull()
    await click(q(div, 'editor-back-btn'))
    expect(q(div, 'editor-header')).toBeNull()
    expect(q(div, 'pdf-export-result-sheet')).toBeNull()
  })

  it('shares the original when the export gives the unchanged session', async () => {
    fake.exportImpl = async () => ({ kind: 'session-original', fileName: 'Untitled.md' })
    const div = await openDocument()
    await chooseExport(div)
    expect(fake.shares).toBe(1)
    expect(q(div, 'pdf-export-result-sheet')).toBeNull()
    expect(q(div, 'pdf-export-progress')).toBeNull()
  })

  it('refuses a protected document before making anything', async () => {
    fake.encrypted = true
    const div = await openDocument()
    await chooseExport(div)
    expect(fake.exportCalls).toHaveLength(0)
    expect(q(div, 'pdf-export-progress')).toBeNull()
    expect(toastText(div)).toContain('보호된 문서는')
  })
})

describe('printing from the More sheet', () => {
  it('shows the progress while the PDF is made, then opens the print dialog without a sheet', async () => {
    const made = deferred<EditorPdfExportResult | null>()
    fake.exportImpl = () => made.promise
    const div = await openDocument()
    await choosePrint(div)
    expect(fake.exportCalls).toEqual([{ target: 'print' }])
    expect(q(div, 'pdf-export-progress')).not.toBeNull()
    await act(async () => {
      made.resolve({ kind: 'bytes', bytes: PDF_BYTES, fileName: 'Untitled.md' })
      await settle()
    })
    expect(q(div, 'pdf-export-progress')).toBeNull()
    expect(bridge.printPdfBytes).toHaveBeenCalledTimes(1)
    expect((bridge.printPdfBytes.mock.calls[0]![1] as { bytes: Uint8Array }).bytes).toBe(PDF_BYTES)
    expect(q(div, 'pdf-export-result-sheet')).toBeNull()
  })

  it('ignores a second Print tap while the PDF is still being sent to print', async () => {
    const sent = deferred<void>()
    bridge.printPdfBytes.mockImplementation(() => sent.promise)
    const div = await openDocument()
    await choosePrint(div)
    expect(bridge.printPdfBytes).toHaveBeenCalledTimes(1)
    expect(q(div, 'pdf-export-progress')).toBeNull()
    await choosePrint(div)
    expect(fake.exportCalls).toHaveLength(1)
    expect(bridge.printPdfBytes).toHaveBeenCalledTimes(1)
    await act(async () => {
      sent.resolve()
      await settle()
    })
    // once the send settles, Print works again
    await choosePrint(div)
    expect(fake.exportCalls).toHaveLength(2)
    expect(bridge.printPdfBytes).toHaveBeenCalledTimes(2)
  })

  it('allows printing again after the send fails', async () => {
    bridge.printPdfBytes.mockImplementationOnce(async () => {
      throw new Error('send failed')
    })
    const div = await openDocument()
    await choosePrint(div)
    await choosePrint(div)
    expect(fake.exportCalls).toHaveLength(2)
    expect(bridge.printPdfBytes).toHaveBeenCalledTimes(2)
  })

  it('prints an unchanged PDF session from its original', async () => {
    fake.exportImpl = async () => ({ kind: 'session-original', fileName: 'Untitled.md' })
    const div = await openDocument()
    await choosePrint(div)
    expect(bridge.printSessionPdf).toHaveBeenCalledWith(expect.anything(), 'untitled-1')
    expect(q(div, 'pdf-export-progress')).toBeNull()
  })

  it('refuses a protected document', async () => {
    fake.encrypted = true
    const div = await openDocument()
    await choosePrint(div)
    expect(fake.exportCalls).toHaveLength(0)
    expect(toastText(div)).toContain('보호된 문서는')
  })
})
