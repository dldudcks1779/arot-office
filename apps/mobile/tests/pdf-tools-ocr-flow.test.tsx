/**
 * Mobile PDF tools "Scan PDF OCR" UI flow tests:
 * - catalog entry, icon, PC name/description
 * - Android first-use ML Kit notice (same `scanMlKitNotice:v1` tip id as Document Scan)
 *   - accepting saves the tip and unlocks the tool
 *   - declining shows the unavailable-after-decline screen and blocks running
 *   - already-accepted tip skips the notice
 * - device without OCR support shows the unavailable screen
 * - options form: `reocrExisting` defaults to false, `applyPages` validated
 * - running with progress, [Stop], offline-ocr error, no-ocr-changes error
 * - result sheet: `doneOcr` summary with [Open], [Share], [Save to…]
 */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { ScanCapability } from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../src/renderer/home/homeHost'
import {
  resetHomePrefsForTest,
  updateHomePrefs,
  getHomePrefs,
} from '../src/renderer/home/prefsStore'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { MOBILE_PDF_TOOLS } from '../src/renderer/tools/catalog'
import type { PdfToolsEngine, ToolFile, ToolRunOutcome } from '../src/renderer/tools/engine/types'
import { PdfToolsEnvProvider, type PdfToolsEnv } from '../src/renderer/tools/env'
import PdfToolsFlowScreen from '../src/renderer/tools/flow/Flow'
import { SCAN_MLKIT_NOTICE_TIP_ID } from '../src/renderer/tools/scan/scanEnv'
import { ToolsList } from '../src/renderer/tools/ToolsList'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const en = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('en', key, params)

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

const androidCap: ScanCapability = {
  platform: 'android',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: true,
}

const iosCap: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
}

const unavailableCap: ScanCapability = {
  platform: 'desktop',
  scannerSupported: false,
  ocrSupported: false,
  koreanOcrSupported: false,
  usesMlKit: false,
  unavailableReason: 'unsupportedPlatform',
}

function makeHost(withCopy = true) {
  const invoke = vi.fn(async (cmd: string) =>
    cmd === 'mobile_pdf_tools_save_copy' ? { name: 'doc-ocr.pdf' } : { ok: true },
  )
  const client = {
    transport: { invoke, listen: vi.fn() },
    pickOpenFile: vi.fn(),
    setAppPrefs: vi.fn(async (patch: Record<string, unknown>) => patch),
  } as unknown as MobileClient
  const host = {
    client,
    openSession: vi.fn(async () => {}),
    createNew: vi.fn(async () => {}),
    showToast: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    openSettings: vi.fn(),
    ...(withCopy ? { openUntitledCopy: vi.fn(async () => {}) } : {}),
  }
  return { host: host as HomeHost & typeof host, invoke }
}

function makeEngine() {
  const engine = {
    inspect: vi.fn(async () => ({ ok: true as const, pages: 3, sizeBytes: 4096 })),
    run: vi.fn(),
    findBlankPages: vi.fn(),
    scanForOcr: vi.fn(),
    zip: vi.fn(),
    stop: vi.fn(),
    dispose: vi.fn(),
  }
  return engine as unknown as PdfToolsEngine & typeof engine
}

const roots: Root[] = []
const containers: HTMLElement[] = []

beforeEach(() => {
  resetHomePrefsForTest()
  vi.spyOn(window.history, 'back').mockImplementation(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
})

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount())
  while (containers.length > 0) containers.pop()?.remove()
  vi.restoreAllMocks()
})

async function flush(times = 5) {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
  }
}

async function mount(node: ReactNode, env: PdfToolsEnv) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  containers.push(el)
  const root = createRoot(el)
  roots.push(root)
  await act(async () => {
    root.render(
      <BackStackProvider>
        <PdfToolsEnvProvider value={env}>{node}</PdfToolsEnvProvider>
      </BackStackProvider>,
    )
  })
  await flush()
  return el
}

const body = () => document.body

function button(text: string): HTMLButtonElement {
  const found = [...body().querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
  )
  if (!found) throw new Error(`no button "${text}"`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

async function pickPdf(name = 'scan.pdf') {
  const picker = body().querySelector<HTMLInputElement>('[data-testid="pdf-tools-file-input"]')!
  Object.defineProperty(picker, 'files', {
    value: [new File(['%PDF-1.7'], name, { type: 'application/pdf' })],
    configurable: true,
  })
  await act(async () => {
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

describe('Scan PDF OCR in catalog and tools list', () => {
  it('lists ocr in MOBILE_PDF_TOOLS and renders its PC title, description and icon', async () => {
    expect(MOBILE_PDF_TOOLS).toContain('ocr')
    const { host } = makeHost()
    const onPickTool = vi.fn()
    await mount(<ToolsList host={host} onPickTool={onPickTool} />, {})
    const card = body().querySelector<HTMLButtonElement>('[data-testid="pdf-tool-ocr"]')!
    expect(card).not.toBeNull()
    expect(card.textContent).toContain(en('pdfToolsToolOcr'))
    expect(card.textContent).toContain(en('pdfToolsDescOcr'))
    expect(card.querySelector('svg')).not.toBeNull()
    await click(card)
    expect(onPickTool).toHaveBeenCalledWith('ocr')
  })
})

describe('Scan PDF OCR ML Kit notice and availability', () => {
  it('shows the ML Kit notice on Android first use, saves scanMlKitNotice:v1 on accept, and proceeds to files', async () => {
    const { host } = makeHost()
    const engine = makeEngine()
    await mount(
      <PdfToolsFlowScreen host={host} start={{ kind: 'tool', tool: 'ocr' }} onClose={vi.fn()} />,
      {
        createEngine: () => engine,
        ocr: { checkCapability: async () => androidCap },
      },
    )

    const noticeSheet = body().querySelector('[data-testid="pdf-tools-ocr-notice-sheet"]')
    expect(noticeSheet).not.toBeNull()
    expect(noticeSheet!.textContent).toContain(en('scanNoticeTitle'))
    expect(noticeSheet!.textContent).toContain(en('scanNoticeBody'))
    expect(body().querySelector('[data-testid="pdf-tools-files"]')).toBeNull()

    await click(body().querySelector<HTMLElement>('[data-testid="pdf-tools-ocr-notice-accept"]')!)
    expect(getHomePrefs().tipsSeen).toContain(SCAN_MLKIT_NOTICE_TIP_ID)
    expect(body().querySelector('[data-testid="pdf-tools-ocr-notice-sheet"]')).toBeNull()
    expect(body().querySelector('[data-testid="pdf-tools-files"]')).not.toBeNull()
  })

  it('blocks the tool with a message when the user declines the ML Kit notice', async () => {
    const { host } = makeHost()
    const engine = makeEngine()
    await mount(
      <PdfToolsFlowScreen host={host} start={{ kind: 'tool', tool: 'ocr' }} onClose={vi.fn()} />,
      {
        createEngine: () => engine,
        ocr: { checkCapability: async () => androidCap },
      },
    )

    await click(body().querySelector<HTMLElement>('[data-testid="pdf-tools-ocr-notice-decline"]')!)
    expect(getHomePrefs().tipsSeen).not.toContain(SCAN_MLKIT_NOTICE_TIP_ID)
    const declined = body().querySelector('[data-testid="pdf-tools-ocr-declined"]')
    expect(declined).not.toBeNull()
    expect(declined!.textContent).toContain(en('pdfToolsOcrMlKitDeclined'))
    expect(body().querySelector('[data-testid="pdf-tools-files"]')).toBeNull()
  })

  it('skips the ML Kit notice when scanMlKitNotice:v1 was already accepted', async () => {
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_NOTICE_TIP_ID] })
    const { host } = makeHost()
    const engine = makeEngine()
    await mount(
      <PdfToolsFlowScreen host={host} start={{ kind: 'tool', tool: 'ocr' }} onClose={vi.fn()} />,
      {
        createEngine: () => engine,
        ocr: { checkCapability: async () => androidCap },
      },
    )

    expect(body().querySelector('[data-testid="pdf-tools-ocr-notice-sheet"]')).toBeNull()
    expect(body().querySelector('[data-testid="pdf-tools-files"]')).not.toBeNull()
  })

  it('shows unavailable view when on-device OCR is not supported', async () => {
    const { host } = makeHost()
    const engine = makeEngine()
    await mount(
      <PdfToolsFlowScreen host={host} start={{ kind: 'tool', tool: 'ocr' }} onClose={vi.fn()} />,
      {
        createEngine: () => engine,
        ocr: { checkCapability: async () => unavailableCap },
      },
    )

    const unavail = body().querySelector('[data-testid="pdf-tools-ocr-unavailable"]')
    expect(unavail).not.toBeNull()
    expect(unavail!.textContent).toContain(en('pdfToolsOcrUnavailable'))
    expect(body().querySelector('[data-testid="pdf-tools-files"]')).toBeNull()
  })
})

describe('Scan PDF OCR options, running, stop, errors and result sheet', () => {
  it('defaults reocrExisting to false, runs OCR with progress, and shows doneOcr result with Open/Share/Save', async () => {
    const { host, invoke } = makeHost(true)
    const engine = makeEngine()
    const runGate = deferred<ToolRunOutcome>()
    let receivedOptions: Record<string, unknown> | null = null
    let progressCb: ((done: number, total: number) => void) | undefined

    await mount(
      <PdfToolsFlowScreen host={host} start={{ kind: 'tool', tool: 'ocr' }} onClose={vi.fn()} />,
      {
        createEngine: () => engine,
        editorOpens: (ext) => ext === 'pdf',
        ocr: {
          checkCapability: async () => iosCap,
          runOcr: async (_eng, _file: ToolFile, options, onProgress) => {
            receivedOptions = options as Record<string, unknown>
            progressCb = onProgress
            return runGate.promise
          },
        },
      },
    )

    await pickPdf('lecture.pdf')
    await click(button(en('pdfToolsNext')))

    const sheet = body().querySelector('[data-testid="pdf-tools-options-sheet"]')!
    expect(sheet).not.toBeNull()
    const toggleLabel = [...sheet.querySelectorAll('label:has(input)')].find(
      (l) => l.textContent?.trim() === en('pdfToolsOptReocrExisting'),
    )
    const toggle = toggleLabel?.querySelector<HTMLInputElement>('input') ?? null
    expect(toggle).not.toBeNull()
    expect(toggle!.checked).toBe(false)

    await click(button(en('pdfToolsStart')))
    expect(receivedOptions).toEqual({ applyPages: '', reocrExisting: false })

    await act(async () => progressCb?.(2, 3))
    expect(body().textContent).toContain(en('pdfToolsWorkingProgress', { done: 2, total: 3 }))

    await act(async () =>
      runGate.resolve({
        ok: true,
        files: [
          {
            name: 'lecture-ocr.pdf',
            mime: 'application/pdf',
            bytes: new Uint8Array([1, 2, 3, 4]),
          },
        ],
        ocrSummary: { ocredPages: 2, skippedPages: 1 },
      }),
    )
    await flush()

    const result = body().querySelector('[data-testid="pdf-tools-result-sheet"]')!
    expect(result).not.toBeNull()
    expect(result.textContent).toContain(
      en('pdfToolsDoneOcr', { name: 'lecture-ocr.pdf', ocred: 2, skipped: 1 }),
    )
    expect(button(en('pdfToolsOpen'))).toBeTruthy()
    expect(button(en('pdfToolsShare'))).toBeTruthy()
    expect(button(en('pdfToolsSaveCopy'))).toBeTruthy()

    await click(button(en('pdfToolsSaveCopy')))
    expect(invoke).toHaveBeenCalledWith(
      'mobile_pdf_tools_save_copy',
      expect.objectContaining({ suggestedName: 'lecture-ocr.pdf', mime: 'application/pdf' }),
    )
  })

  it('passes reocrExisting=true when toggled and supports [Stop] mid-run', async () => {
    const { host } = makeHost(false)
    const engine = makeEngine()
    let capturedSignal: AbortSignal | undefined
    let capturedOptions: Record<string, unknown> | undefined
    const runGate = deferred<ToolRunOutcome>()

    await mount(
      <PdfToolsFlowScreen host={host} start={{ kind: 'tool', tool: 'ocr' }} onClose={vi.fn()} />,
      {
        createEngine: () => engine,
        ocr: {
          checkCapability: async () => iosCap,
          runOcr: async (_eng, _file, options, _onProgress, signal) => {
            capturedOptions = options as Record<string, unknown>
            capturedSignal = signal
            signal.addEventListener('abort', () =>
              runGate.resolve({ ok: false, reason: 'stopped' }),
            )
            return runGate.promise
          },
        },
      },
    )

    await pickPdf('doc.pdf')
    await click(button(en('pdfToolsNext')))
    const sheet = body().querySelector('[data-testid="pdf-tools-options-sheet"]')!
    const toggleLabel = [...sheet.querySelectorAll('label:has(input)')].find(
      (l) => l.textContent?.trim() === en('pdfToolsOptReocrExisting'),
    )
    const toggle = toggleLabel?.querySelector<HTMLInputElement>('input') ?? null
    expect(toggle).not.toBeNull()
    await click(toggle!)
    await click(button(en('pdfToolsStart')))

    expect(capturedOptions).toEqual({ applyPages: '', reocrExisting: true })
    expect(capturedSignal?.aborted).toBe(false)

    await click(button(en('pdfToolsStop')))
    expect(capturedSignal?.aborted).toBe(true)
    expect(engine.stop).toHaveBeenCalledTimes(1)
    expect(body().querySelector('[data-testid="pdf-tools-options-sheet"]')).not.toBeNull()
    expect(host.showToast).toHaveBeenCalledWith(en('pdfToolsStopped'))
  })

  it('shows offline-ocr and no-ocr-changes notices in the options sheet', async () => {
    const { host } = makeHost(false)
    const engine = makeEngine()
    const outcomes: ToolRunOutcome[] = [
      { ok: false, reason: 'offline-ocr' },
      { ok: false, reason: 'no-ocr-changes' },
    ]
    let idx = 0

    await mount(
      <PdfToolsFlowScreen host={host} start={{ kind: 'tool', tool: 'ocr' }} onClose={vi.fn()} />,
      {
        createEngine: () => engine,
        ocr: {
          checkCapability: async () => iosCap,
          runOcr: async () => outcomes[idx++]!,
        },
      },
    )

    await pickPdf('scan.pdf')
    await click(button(en('pdfToolsNext')))

    await click(button(en('pdfToolsStart')))
    expect(body().querySelector('[data-testid="pdf-tools-notice"]')?.textContent).toBe(
      en('pdfToolsOcrOffline'),
    )

    await click(button(en('pdfToolsStart')))
    expect(body().querySelector('[data-testid="pdf-tools-notice"]')?.textContent).toBe(
      en('pdfToolsErrNoOcrChanges'),
    )
  })
})
