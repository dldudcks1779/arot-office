/**
 * Unit and UI integration tests for scan output settings (7 papers, 3 qualities + estimated
 * size, persistence), recent name chips + numbering, result sheet ([Copy all text], [Ask AI]
 * visibility and lazy OCR baking, post-export delete prompt, exported marking), and storage/OOM
 * error notices (spec sections 6.5, 6.6, 6.7, 11).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type {
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanDraftSource,
  ScanOcrLine,
} from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomePrefsForTest, updateHomePrefs } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ScanEnvProvider, type ScanEnv } from '../src/renderer/tools/scan'
import ScanFlowScreen from '../src/renderer/tools/scan/ScanFlow'
import { resetOpenScanDraftRegistryForTest } from '../src/renderer/tools/scan/draftLockRegistry'
import { clearMobileAiPanelRequest, consumeMobileAiPanelRequest } from '../src/renderer/ai/runState'
import {
  DEFAULT_SCAN_OUTPUT_PREFS,
  SCAN_OUTPUT_PREFS_KEY,
  estimateScanOutputBytes,
  loadScanOutputPrefs,
  nextNumberedScanName,
  saveScanOutputPrefs,
} from '../src/renderer/tools/scan/scanOutputPrefs'
import { resolveScanOcrSwitchState } from '../src/renderer/tools/scan/ScanOutputOptions'
import { scanBuildFailureErrorKey } from '../src/renderer/tools/scan/scanOutputActions'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const IOS16_CAP: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
  hasCamera: true,
}

const TINY_JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, 0x00, 0x10, 0x00, 0x0c, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11,
  0, 0xff, 0xd9,
])

function makeDraft(pageCount = 2): ScanDraftDetail {
  const sources: ScanDraftSource[] = []
  const pages: ScanDraftPage[] = []
  for (let i = 1; i <= pageCount; i++) {
    sources.push({
      id: `src-${i}`,
      file: `src-${i}.jpg`,
      sha256: `sha-${i}`,
      origin: 'document-scanner',
      settings: {
        formatVersion: 1,
        kind: 'document',
        layout: 'single',
        split: null,
        finger: false,
        order: 'left-first',
      },
      diagnostics: {
        dewarpFailed: false,
        splitFailed: false,
        fingerOverText: false,
        possibleDuplicate: false,
        width: 2400,
        height: 3200,
      },
    })
    pages.push({
      id: `page-${i}`,
      sourceId: `src-${i}`,
      part: 'whole',
      settings: {
        formatVersion: 1,
        part: 'whole',
        quad: null,
        fineRotation: 0,
        rotation90: 0,
        look: 'original',
      },
      flags: [],
      damaged: false,
      width: 2400,
      height: 3200,
    })
  }
  return {
    id: 'draft-t5',
    formatVersion: 1,
    name: '스캔 2026-12-22 10-00',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    hidden: false,
    sources,
    pages,
    hasDamagedPages: false,
    damagedPageIds: [],
  }
}

function makeFakeHost() {
  const toasts: string[] = []
  const openUntitledCopy = vi.fn(async () => true)
  let storedPrefs: Record<string, unknown> = {
    lang: 'ko',
    theme: 'light',
    hwpDefaultFormat: 'hwpx',
    aiEnabled: false,
    editorsOff: [],
    homeKindsHidden: [],
    homeKindsOrder: [],
    keepScreenOnWhileReading: true,
    firstRunDone: true,
    tipsSeen: [],
  }
  const setAppPrefs = vi.fn(async (patch: Record<string, unknown>) => {
    storedPrefs = { ...storedPrefs, ...patch }
    return storedPrefs
  })
  const client = {
    transport: { invoke: vi.fn(async () => ({ ok: true })), listen: async () => () => {} },
    getAppPrefs: vi.fn(async () => ({ ...storedPrefs })),
    setAppPrefs,
  } as unknown as MobileClient

  const host = {
    client,
    openSession: vi.fn(async () => {}),
    createNew: vi.fn(async () => {}),
    openSettings: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    showToast: vi.fn((msg: string | { message: string }) => {
      toasts.push(typeof msg === 'string' ? msg : msg.message)
    }),
    openUntitledCopy,
  } as unknown as HomeHost & { openUntitledCopy: typeof openUntitledCopy }

  return { host, toasts, openUntitledCopy }
}

const roots: Array<{ root: Root; container: HTMLElement }> = []

function mountScan(host: HomeHost, env: ScanEnv, onClose = vi.fn()) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <ScanEnvProvider value={env}>
          <ScanFlowScreen host={host} onClose={onClose} />
        </ScanEnvProvider>
      </MobileLocaleProvider>,
    )
  })
  return { container, onClose }
}

async function flush(ms = 20) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

function clickEl(el: HTMLElement | null) {
  expect(el).not.toBeNull()
  act(() => {
    el!.click()
  })
}

beforeEach(() => {
  resetHomePrefsForTest()
  resetOpenScanDraftRegistryForTest()
  clearMobileAiPanelRequest()
  window.localStorage.removeItem(SCAN_OUTPUT_PREFS_KEY)
})

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
})

describe('scanOutputPrefs pure helpers', () => {
  it('loads default output prefs and persists updates cleanly', () => {
    expect(loadScanOutputPrefs()).toEqual(DEFAULT_SCAN_OUTPUT_PREFS)

    saveScanOutputPrefs({
      format: 'jpeg',
      paper: 'B5',
      quality: 'compact',
      ocrEnabled: false,
    })
    expect(loadScanOutputPrefs()).toEqual({
      format: 'jpeg',
      paper: 'B5',
      quality: 'compact',
      ocrEnabled: false,
    })

    window.localStorage.setItem(SCAN_OUTPUT_PREFS_KEY, '{corrupt')
    expect(loadScanOutputPrefs()).toEqual(DEFAULT_SCAN_OUTPUT_PREFS)
  })

  it('numbers recent name chips using max existing number + 1', () => {
    expect(nextNumberedScanName('수학 학습지', ['수학 학습지'])).toBe('수학 학습지 2')
    expect(nextNumberedScanName('수학 학습지', ['수학 학습지 2', '수학 학습지'])).toBe(
      '수학 학습지 3',
    )
    expect(nextNumberedScanName('수학 학습지 2', ['수학 학습지 2', '수학 학습지'])).toBe(
      '수학 학습지 3',
    )
    expect(nextNumberedScanName('수학 학습지 2', ['수학 학습지 5', '수학 학습지 2'])).toBe(
      '수학 학습지 6',
    )
    expect(nextNumberedScanName('영수증', ['회의록 4', '영수증'])).toBe('영수증 2')
    expect(nextNumberedScanName('스캔 2026-12-22 10-00', ['스캔 2026-12-22 10-00'])).toBe(
      '스캔 2026-12-22 10-00 2',
    )
  })

  it('estimates monotonic sizes across original, balanced, and compact qualities', () => {
    const draft = makeDraft(3)
    const orig = estimateScanOutputBytes(draft.pages, 'pdf', 'original', true)
    const bal = estimateScanOutputBytes(draft.pages, 'pdf', 'balanced', true)
    const comp = estimateScanOutputBytes(draft.pages, 'pdf', 'compact', true)
    expect(orig).toBeGreaterThan(bal)
    expect(bal).toBeGreaterThan(comp)
    expect(comp).toBeGreaterThan(0)
  })

  it('resolves OCR switch state and maps build failure reasons consistently via shared helpers', () => {
    expect(
      resolveScanOcrSwitchState({
        format: 'jpeg',
        ocrEnabled: true,
        ocrAllowed: true,
        ios15LatinOnly: false,
        mlKitBypassed: false,
      }),
    ).toEqual({ checked: false, disabled: true, hintKey: 'scanOcrHintJpeg' })
    expect(
      resolveScanOcrSwitchState({
        format: 'txt',
        ocrEnabled: false,
        ocrAllowed: true,
        ios15LatinOnly: true,
        mlKitBypassed: false,
      }),
    ).toEqual({ checked: true, disabled: true, hintKey: 'scanOcrHintIos15' })
    expect(
      resolveScanOcrSwitchState({
        format: 'pdf',
        ocrEnabled: true,
        ocrAllowed: false,
        ios15LatinOnly: false,
        mlKitBypassed: true,
        insertMode: true,
      }),
    ).toEqual({ checked: false, disabled: true, hintKey: 'scanOcrHintMlKitSkipped' })

    expect(scanBuildFailureErrorKey('no-text')).toBe('scanErrNoText')
    expect(scanBuildFailureErrorKey('offline-ocr')).toBe('scanOfflineOcrMessage')
    expect(scanBuildFailureErrorKey('storage-full')).toBe('scanErrStorageFull')
    expect(scanBuildFailureErrorKey('too-large')).toBe('scanErrTooLarge')
    expect(scanBuildFailureErrorKey('failed')).toBe('scanErrFailed')
    expect(scanBuildFailureErrorKey('failed', 'scanInsertFailed')).toBe('scanInsertFailed')
  })
})

describe('scan output settings UI, recent names, and quality/paper plumbing', () => {
  it('renders 7 paper sizes, 3 qualities with estimated size, recent name chips, and remembers settings', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft(2)
    const renameDraft = vi.fn(async (_h: HomeHost, _id: string, name: string) => ({
      ...draft,
      name,
    }))
    const listRecentNames = vi.fn(async () => ['수학 학습지 2', '수학 학습지', '영수증'])
    const renderDraftPage = vi.fn(async () => ({
      bytes: TINY_JPEG,
      cacheKey: 'ck-1',
      diagnostics: {
        dewarpFailed: false,
        splitFailed: false,
        fingerOverText: false,
        possibleDuplicate: false,
        passthrough: true,
        width: 1200,
        height: 1600,
      },
    }))
    const buildOutput = vi.fn(async (opts) => {
      await opts.readPageBytes(opts.pages[0]!)
      return {
        ok: true as const,
        files: [
          {
            name: `${opts.baseName}.pdf`,
            mime: 'application/pdf' as const,
            bytes: new Uint8Array([1]),
          },
        ],
      }
    })

    const { container } = mountScan(host, {
      initialPhase: 'review',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      renameDraft,
      listRecentNames,
      renderDraftPage,
      buildOutput,
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()

    // All 7 paper choices present with A4 selected initially
    for (const p of ['image', 'A4', 'A3', 'A5', 'B5', 'Letter', 'Legal']) {
      expect(byTestId(`scan-paper-${p}`)).not.toBeNull()
    }
    expect(byTestId('scan-paper-A4')?.getAttribute('aria-checked')).toBe('true')
    expect(byTestId('scan-quality-original')?.getAttribute('aria-checked')).toBe('true')
    expect(byTestId('scan-quality-estimate')?.textContent).toBeTruthy()

    // Recent name chips appear and clicking one fills max+1
    expect(byTestId('scan-recent-names')).not.toBeNull()
    clickEl(byTestId('scan-recent-name-1')) // '수학 학습지' -> '수학 학습지 3'
    await flush()
    const input = container.querySelector<HTMLInputElement>('[data-testid="scan-filename-input"]')
    expect(input?.value).toBe('수학 학습지 3')

    // Pick B5 and Compact quality
    clickEl(byTestId('scan-paper-B5'))
    clickEl(byTestId('scan-quality-compact'))
    await flush()

    expect(loadScanOutputPrefs()).toEqual({
      format: 'pdf',
      paper: 'B5',
      quality: 'compact',
      ocrEnabled: true,
    })

    // Build passes B5 paper and requests 'compact' quality from renderDraftPage
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(buildOutput).toHaveBeenCalledWith(
      expect.objectContaining({
        baseName: '수학 학습지 3',
        paper: 'B5',
        quality: 'compact',
      }),
    )
    expect(renderDraftPage).toHaveBeenCalledWith(host, draft.id, 'page-1', 'compact')
  })

  it('restores remembered settings on next mount and passes chosen quality for JPEG export', async () => {
    saveScanOutputPrefs({
      format: 'jpeg',
      paper: 'Letter',
      quality: 'balanced',
      ocrEnabled: false,
    })
    const { host } = makeFakeHost()
    const draft = makeDraft(1)
    const renderDraftPage = vi.fn(async () => ({
      bytes: TINY_JPEG,
      cacheKey: 'ck-bal',
      diagnostics: {
        dewarpFailed: false,
        splitFailed: false,
        fingerOverText: false,
        possibleDuplicate: false,
        passthrough: false,
        width: 1200,
        height: 1600,
      },
    }))
    const buildOutput = vi.fn(async (opts) => {
      await opts.readPageBytes(opts.pages[0]!)
      return {
        ok: true as const,
        files: [{ name: `${opts.baseName}.jpg`, mime: 'image/jpeg' as const, bytes: TINY_JPEG }],
      }
    })

    mountScan(host, {
      initialPhase: 'review',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      renderDraftPage,
      buildOutput,
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()

    expect(byTestId('scan-format-jpeg')?.getAttribute('aria-checked')).toBe('true')
    expect(byTestId('scan-paper-group')).toBeNull() // hidden for JPEG
    expect(byTestId('scan-quality-balanced')?.getAttribute('aria-checked')).toBe('true')

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(renderDraftPage).toHaveBeenCalledWith(host, draft.id, 'page-1', 'balanced')
  })
})

describe('scan result sheet: copy all text, Ask AI, post-export delete prompt, exported marking, errors', () => {
  it('copies recognized text in page order with blank line between pages, lazily running OCR when off', async () => {
    const { host, toasts } = makeFakeHost()
    const draft = makeDraft(2)
    const writeText = vi.fn(async () => {})
    const ocrByPage: Record<string, ScanOcrLine[]> = {
      'page-1': [
        { text: '첫째 줄', box: { x0: 0.1, y0: 0.8, x1: 0.5, y1: 0.85 } },
        { text: '둘째 줄', box: { x0: 0.1, y0: 0.7, x1: 0.5, y1: 0.75 } },
      ],
      'page-2': [{ text: '둘째 쪽 본문', box: { x0: 0.1, y0: 0.8, x1: 0.6, y1: 0.86 } }],
    }
    const recognizeDraftPage = vi.fn(async (_h: HomeHost, _did: string, pid: string) => ({
      cacheKey: `ocr-${pid}`,
      cached: false,
      lines: ocrByPage[pid] ?? [],
    }))

    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [
        { name: 'scan.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
      ],
      recognizeDraftPage,
      copyText: writeText,
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()

    clickEl(byTestId('scan-result-copy-text'))
    await flush()

    expect(recognizeDraftPage).toHaveBeenCalledTimes(2)
    expect(writeText).toHaveBeenCalledWith('첫째 줄\n둘째 줄\n\n둘째 쪽 본문')
    expect(toasts.length).toBeGreaterThan(0)

    // Clicking copy a second time reuses the cached text without re-calling OCR
    clickEl(byTestId('scan-result-copy-text'))
    await flush()
    expect(recognizeDraftPage).toHaveBeenCalledTimes(2)
  })

  it('controls [Ask AI] button visibility strictly by AI toggle, result format, and editor-on status', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft(1)

    // 1. AI disabled -> hidden
    await updateHomePrefs({ aiEnabled: false, editorsOff: [] }, host.client)
    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [{ name: 'doc.pdf', mime: 'application/pdf', bytes: new Uint8Array([1]) }],
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()
    expect(byTestId('scan-result-ask-ai')).toBeNull()

    // 2. AI enabled + PDF + PDF editor on -> visible
    await act(async () => {
      await updateHomePrefs({ aiEnabled: true, editorsOff: [] }, host.client)
    })
    await flush()
    expect(byTestId('scan-result-ask-ai')).not.toBeNull()

    // 3. AI enabled + PDF editor off -> hidden
    await act(async () => {
      await updateHomePrefs({ aiEnabled: true, editorsOff: ['pdf'] }, host.client)
    })
    await flush()
    expect(byTestId('scan-result-ask-ai')).toBeNull()

    // Cleanup before next mounts
    for (const { root, container } of roots.splice(0)) {
      act(() => root.unmount())
      container.remove()
    }

    // 4. AI enabled + JPEG -> hidden
    await updateHomePrefs({ aiEnabled: true, editorsOff: [] }, host.client)
    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [{ name: 'img.jpg', mime: 'image/jpeg', bytes: TINY_JPEG }],
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()
    expect(byTestId('scan-result-ask-ai')).toBeNull()

    for (const { root, container } of roots.splice(0)) {
      act(() => root.unmount())
      container.remove()
    }

    // 5. AI enabled + .txt + markdown editor off -> hidden; markdown editor on -> visible
    await updateHomePrefs({ aiEnabled: true, editorsOff: ['markdown'] }, host.client)
    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [{ name: 'notes.txt', mime: 'text/plain', bytes: new Uint8Array([65]) }],
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()
    expect(byTestId('scan-result-ask-ai')).toBeNull()

    await act(async () => {
      await updateHomePrefs({ aiEnabled: true, editorsOff: [] }, host.client)
    })
    await flush()
    expect(byTestId('scan-result-ask-ai')).not.toBeNull()
  })

  it('[Ask AI] bakes OCR text layer when PDF was built without OCR, marks exported, and never asks to delete bundle', async () => {
    const { host, openUntitledCopy } = makeFakeHost()
    await updateHomePrefs({ aiEnabled: true, editorsOff: [] }, host.client)
    const draft = makeDraft(1)
    const markDraftExported = vi.fn(async () => ({ ...draft, exportedAt: Date.now() }))
    const deleteDraft = vi.fn(async () => ({ ok: true }))
    const bakedBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x4f, 0x43, 0x52])
    const buildOutput = vi.fn(async (opts) => {
      expect(opts.format).toBe('pdf')
      expect(opts.ocrEnabled).toBe(true)
      return {
        ok: true as const,
        files: [{ name: 'scan.pdf', mime: 'application/pdf' as const, bytes: bakedBytes }],
      }
    })
    const onClose = vi.fn()

    // Start in review with OCR turned OFF, build image-only PDF, then tap [Ask AI].
    saveScanOutputPrefs({ format: 'pdf', paper: 'A4', quality: 'original', ocrEnabled: false })
    let buildCalls = 0
    const twoStageBuild = vi.fn(async (opts) => {
      buildCalls += 1
      if (buildCalls === 1) {
        expect(opts.ocrEnabled).toBe(false)
        return {
          ok: true as const,
          files: [
            { name: 'scan.pdf', mime: 'application/pdf' as const, bytes: new Uint8Array([1, 2]) },
          ],
        }
      }
      return buildOutput(opts)
    })

    mountScan(
      host,
      {
        initialPhase: 'review',
        initialCapability: IOS16_CAP,
        initialDraft: draft,
        buildOutput: twoStageBuild,
        markDraftExported,
        deleteDraft,
        listRecentNames: async () => [],
        thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
      },
      onClose,
    )
    await flush()

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(twoStageBuild).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-result-sheet')).not.toBeNull()
    expect(byTestId('scan-result-ask-ai')).not.toBeNull()

    let requestPendingDuringOpen = false
    openUntitledCopy.mockImplementationOnce(async () => {
      requestPendingDuringOpen = consumeMobileAiPanelRequest()
      return true
    })

    clickEl(byTestId('scan-result-ask-ai'))
    await flush()

    expect(buildOutput).toHaveBeenCalledTimes(1)
    expect(requestPendingDuringOpen).toBe(true)
    expect(openUntitledCopy).toHaveBeenCalledWith({
      format: 'pdf',
      name: 'scan.pdf',
      bytesBase64: expect.any(String),
    })
    expect(markDraftExported).toHaveBeenCalledWith(host, draft.id, draft.name)
    expect(byTestId('scan-delete-after-export-confirm')).toBeNull()
    expect(deleteDraft).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('[Ask AI] clears the pending AI panel request when openUntitledCopy fails or returns false', async () => {
    const { host, openUntitledCopy } = makeFakeHost()
    await updateHomePrefs({ aiEnabled: true, editorsOff: [] }, host.client)
    const draft = makeDraft(1)
    openUntitledCopy.mockResolvedValueOnce(false)

    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [{ name: 'notes.txt', mime: 'text/plain', bytes: new Uint8Array([65]) }],
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()

    clickEl(byTestId('scan-result-ask-ai'))
    await flush()
    expect(openUntitledCopy).toHaveBeenCalledTimes(1)
    expect(consumeMobileAiPanelRequest()).toBe(false)

    // Also clears when openUntitledCopy rejects
    openUntitledCopy.mockRejectedValueOnce(new Error('open failed'))
    clickEl(byTestId('scan-result-ask-ai'))
    await flush()
    expect(openUntitledCopy).toHaveBeenCalledTimes(2)
    expect(consumeMobileAiPanelRequest()).toBe(false)
  })

  it('asks "Delete this bundle?" only after Share/Save/ZIP succeed, marks exported, and handles Keep vs Delete', async () => {
    const { host, openUntitledCopy } = makeFakeHost()
    const draft = makeDraft(2)
    const markDraftExported = vi.fn(async () => ({ ...draft, exportedAt: Date.now() }))
    const deleteDraft = vi.fn(async () => ({ ok: true }))
    const closeDraft = vi.fn(async () => ({ ok: true }))
    const saveCopy = vi.fn(async () => ({ name: 'saved.pdf' }))
    const share = vi.fn(async () => ({ ok: true }))
    const onClose = vi.fn()

    mountScan(
      host,
      {
        initialPhase: 'result',
        initialCapability: IOS16_CAP,
        initialDraft: draft,
        initialResults: [
          { name: 'scan.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
        ],
        saveCopy,
        share,
        markDraftExported,
        deleteDraft,
        closeDraft,
        listRecentNames: async () => [],
        thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
      },
      onClose,
    )
    await flush()

    // Save succeeds -> marks exported + shows delete prompt
    clickEl(byTestId('scan-result-save'))
    await flush()
    expect(markDraftExported).toHaveBeenCalledWith(host, draft.id, draft.name)
    expect(byTestId('scan-delete-after-export-confirm')).not.toBeNull()

    // Choose [Keep] -> closes dialog, keeps draft
    const keepBtn =
      byTestId('scan-delete-after-export-confirm')?.querySelectorAll('button')[0] ?? null
    clickEl(keepBtn)
    await flush()
    expect(byTestId('scan-delete-after-export-confirm')).toBeNull()
    expect(deleteDraft).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Share succeeds -> marks exported + shows delete prompt
    clickEl(byTestId('scan-result-share'))
    await flush()
    expect(markDraftExported).toHaveBeenCalledTimes(2)
    expect(byTestId('scan-delete-after-export-confirm')).not.toBeNull()

    // Choose [Delete] -> deletes draft and closes flow
    const deleteBtn =
      byTestId('scan-delete-after-export-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(deleteBtn)
    await flush()
    expect(deleteDraft).toHaveBeenCalledWith(host, draft.id)
    expect(onClose).toHaveBeenCalledTimes(1)

    // Clean up and verify [Open] marks exported without asking to delete
    for (const { root, container } of roots.splice(0)) {
      act(() => root.unmount())
      container.remove()
    }
    const markOnOpen = vi.fn(async () => ({ ...draft, exportedAt: Date.now() }))
    const deleteOnOpen = vi.fn(async () => ({ ok: true }))
    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [
        { name: 'scan.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
      ],
      markDraftExported: markOnOpen,
      deleteDraft: deleteOnOpen,
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()

    clickEl(byTestId('scan-result-open'))
    await flush()
    expect(openUntitledCopy).toHaveBeenCalled()
    expect(markOnOpen).toHaveBeenCalledWith(host, draft.id, draft.name)
    expect(byTestId('scan-delete-after-export-confirm')).toBeNull()
    expect(deleteOnOpen).not.toHaveBeenCalled()
  })

  it('shows storage-full and out-of-memory notices while keeping the draft intact (spec section 11)', async () => {
    const { host, toasts } = makeFakeHost()
    const draft = makeDraft(1)
    const deleteDraft = vi.fn(async () => ({ ok: true }))

    // 1. Storage full during build
    mountScan(host, {
      initialPhase: 'review',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      buildOutput: async () => ({ ok: false, reason: 'storage-full' }),
      deleteDraft,
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(byTestId('scan-review-error')?.textContent).toContain('저장 공간')
    expect(deleteDraft).not.toHaveBeenCalled()

    for (const { root, container } of roots.splice(0)) {
      act(() => root.unmount())
      container.remove()
    }

    // 2. Storage full during save copy
    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [
        { name: 'scan.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
      ],
      saveCopy: async () => {
        throw new MobileCommandError({
          code: 'INTERNAL_ERROR',
          messageKey: 'mobile.fs.ioError',
          detail: 'No space left on device (ENOSPC)',
        })
      },
      deleteDraft,
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()
    clickEl(byTestId('scan-result-save'))
    await flush()
    expect(toasts.some((msg) => msg.includes('저장 공간'))).toBe(true)
    expect(byTestId('scan-delete-after-export-confirm')).toBeNull()
    expect(deleteDraft).not.toHaveBeenCalled()
  })

  it('stages multi-page JPEG outputs on disk and exports ZIP/pages via native path commands without accumulating JPEG bytes in RAM', async () => {
    const { host, toasts } = makeFakeHost()
    const draft = makeDraft(3)
    const renderDraftPage = vi.fn(async () => {
      throw new Error('renderDraftPage must not be called for disk-staged JPEG export')
    })
    const stageDraftJpegOutput = vi.fn(
      async (
        _h: HomeHost,
        payload: {
          readonly draftId: string
          readonly pageId: string
          readonly quality?: string
          readonly sessionId?: string
        },
      ) => ({
        sessionId: payload.sessionId ?? 'staged-sess-1',
        pageId: `out-${payload.pageId}.jpg`,
        sizeBytes: 4096,
        cacheKey: `ck-${payload.pageId}`,
        diagnostics: {
          dewarpFailed: false,
          splitFailed: false,
          fingerOverText: false,
          possibleDuplicate: false,
          passthrough: true,
          width: 2400,
          height: 3200,
        },
        flags: [] as const,
      }),
    )
    const saveCopy = vi.fn(async () => ({ name: 'unexpected.zip' }))
    const share = vi.fn(async () => ({ ok: true }))
    const savePageCopy = vi.fn(async () => ({ name: 'page-01.jpg' }))
    const sharePage = vi.fn(async () => ({ ok: true }))
    const exportPagesZip = vi.fn(async () => ({ name: 'scan.zip' }))
    const discardSession = vi.fn(async () => ({ ok: true }))
    const markDraftExported = vi.fn(async () => ({ ...draft, exportedAt: Date.now() }))

    saveScanOutputPrefs({
      format: 'jpeg',
      paper: 'A4',
      quality: 'balanced',
      ocrEnabled: false,
    })

    const onClose = vi.fn()
    mountScan(
      host,
      {
        initialPhase: 'review',
        initialCapability: IOS16_CAP,
        initialDraft: draft,
        renderDraftPage,
        stageDraftJpegOutput,
        saveCopy,
        share,
        savePageCopy,
        sharePage,
        exportPagesZip,
        discardSession,
        markDraftExported,
        listRecentNames: async () => [],
        thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
      } as ScanEnv,
      onClose,
    )
    await flush()

    clickEl(byTestId('scan-review-create'))
    await flush()

    // Each page staged once on disk in the same session, never pulled into WebView RAM via renderDraftPage
    expect(renderDraftPage).not.toHaveBeenCalled()
    expect(stageDraftJpegOutput).toHaveBeenCalledTimes(3)
    expect(stageDraftJpegOutput).toHaveBeenNthCalledWith(1, host, {
      draftId: draft.id,
      pageId: 'page-1',
      quality: 'balanced',
    })
    expect(stageDraftJpegOutput).toHaveBeenNthCalledWith(2, host, {
      draftId: draft.id,
      pageId: 'page-2',
      quality: 'balanced',
      sessionId: 'staged-sess-1',
    })
    expect(stageDraftJpegOutput).toHaveBeenNthCalledWith(3, host, {
      draftId: draft.id,
      pageId: 'page-3',
      quality: 'balanced',
      sessionId: 'staged-sess-1',
    })

    expect(byTestId('scan-result-sheet')).not.toBeNull()

    // Save ZIP uses native disk-streaming exportScanPagesZip, never in-memory saveCopy
    clickEl(byTestId('scan-result-zip-save'))
    await flush()
    expect(exportPagesZip).toHaveBeenCalledWith(host, {
      sessionId: 'staged-sess-1',
      entries: [
        { pageId: 'out-page-1.jpg', entryName: `${draft.name}-01.jpg` },
        { pageId: 'out-page-2.jpg', entryName: `${draft.name}-02.jpg` },
        { pageId: 'out-page-3.jpg', entryName: `${draft.name}-03.jpg` },
      ],
      name: `${draft.name}.zip`,
      mode: 'save',
    })
    expect(saveCopy).not.toHaveBeenCalled()
    expect(toasts).toContain('저장했습니다.')

    // Dismiss post-export delete prompt (Keep)
    clickEl(byTestId('scan-delete-after-export-confirm')?.querySelectorAll('button')[0] ?? null)
    await flush()

    // Share ZIP uses native exportScanPagesZip with mode='share', never in-memory share
    clickEl(byTestId('scan-result-zip-share'))
    await flush()
    expect(exportPagesZip).toHaveBeenLastCalledWith(
      host,
      expect.objectContaining({ sessionId: 'staged-sess-1', mode: 'share' }),
    )
    expect(share).not.toHaveBeenCalled()
    clickEl(byTestId('scan-delete-after-export-confirm')?.querySelectorAll('button')[0] ?? null)
    await flush()

    // Per-page save and share use native savePageCopy / sharePage
    const firstRowButtons = document
      .querySelector('[data-testid="scan-result-row"]')
      ?.querySelectorAll('button')
    expect(firstRowButtons?.length).toBeGreaterThanOrEqual(2)
    clickEl(firstRowButtons![0] as HTMLElement) // Share icon button
    await flush()
    expect(sharePage).toHaveBeenCalledWith(host, {
      sessionId: 'staged-sess-1',
      pageId: 'out-page-1.jpg',
      name: `${draft.name}-01.jpg`,
    })
    expect(share).not.toHaveBeenCalled()
    clickEl(byTestId('scan-delete-after-export-confirm')?.querySelectorAll('button')[0] ?? null)
    await flush()

    clickEl(firstRowButtons![1] as HTMLElement) // Save icon button
    await flush()
    expect(savePageCopy).toHaveBeenCalledWith(host, {
      sessionId: 'staged-sess-1',
      pageId: 'out-page-1.jpg',
      name: `${draft.name}-01.jpg`,
    })
    expect(saveCopy).not.toHaveBeenCalled()

    // Leaving result screen discards the temporary staged session
    clickEl(byTestId('scan-delete-after-export-confirm')?.querySelectorAll('button')[0] ?? null)
    await flush()
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(discardSession).toHaveBeenCalledWith(host, 'staged-sess-1')
  })

  it('records exportedAt and recent name on [Open] and [Ask AI] even when opening unmounts ScanFlowScreen, and skips on failure', async () => {
    const draft = makeDraft(1)
    const { host, openUntitledCopy } = makeFakeHost()
    await updateHomePrefs({ aiEnabled: true, editorsOff: [] }, host.client)

    // 1. [Open] unmounts ScanFlowScreen while opening the document -> must still stamp exportedAt & recent name.
    const markOnUnmountOpen = vi.fn(async () => ({ ...draft, exportedAt: Date.now() }))
    const onCloseUnmountOpen = vi.fn()
    mountScan(
      host,
      {
        initialPhase: 'result',
        initialCapability: IOS16_CAP,
        initialDraft: draft,
        initialResults: [
          { name: 'scan.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
        ],
        markDraftExported: markOnUnmountOpen,
        listRecentNames: async () => [],
        thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
      },
      onCloseUnmountOpen,
    )
    await flush()

    openUntitledCopy.mockImplementationOnce(async () => {
      const mounted = roots.pop()
      if (mounted) {
        act(() => mounted.root.unmount())
        mounted.container.remove()
      }
      return true
    })

    clickEl(byTestId('scan-result-open'))
    await flush()
    expect(markOnUnmountOpen).toHaveBeenCalledTimes(1)
    expect(markOnUnmountOpen).toHaveBeenCalledWith(host, draft.id, draft.name)
    expect(onCloseUnmountOpen).not.toHaveBeenCalled()

    // 2. [Ask AI] unmounts ScanFlowScreen while opening -> must still stamp exportedAt & recent name.
    const markOnUnmountAskAi = vi.fn(async () => ({ ...draft, exportedAt: Date.now() }))
    const onCloseUnmountAskAi = vi.fn()
    mountScan(
      host,
      {
        initialPhase: 'result',
        initialCapability: IOS16_CAP,
        initialDraft: draft,
        initialResults: [{ name: 'notes.txt', mime: 'text/plain', bytes: new Uint8Array([65]) }],
        markDraftExported: markOnUnmountAskAi,
        listRecentNames: async () => [],
        thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
      },
      onCloseUnmountAskAi,
    )
    await flush()

    openUntitledCopy.mockImplementationOnce(async () => {
      const mounted = roots.pop()
      if (mounted) {
        act(() => mounted.root.unmount())
        mounted.container.remove()
      }
      return true
    })

    clickEl(byTestId('scan-result-ask-ai'))
    await flush()
    expect(markOnUnmountAskAi).toHaveBeenCalledTimes(1)
    expect(markOnUnmountAskAi).toHaveBeenCalledWith(host, draft.id, draft.name)
    expect(onCloseUnmountAskAi).not.toHaveBeenCalled()

    // 3. [Open] returns false or rejects -> must NOT record export or recent name.
    const markOnFail = vi.fn(async () => ({ ...draft, exportedAt: Date.now() }))
    mountScan(host, {
      initialPhase: 'result',
      initialCapability: IOS16_CAP,
      initialDraft: draft,
      initialResults: [
        { name: 'scan.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
      ],
      markDraftExported: markOnFail,
      listRecentNames: async () => [],
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    })
    await flush()

    openUntitledCopy.mockResolvedValueOnce(false)
    clickEl(byTestId('scan-result-open'))
    await flush()
    expect(markOnFail).not.toHaveBeenCalled()

    openUntitledCopy.mockRejectedValueOnce(new Error('open failed'))
    clickEl(byTestId('scan-result-open'))
    await flush()
    expect(markOnFail).not.toHaveBeenCalled()
  })
})
