import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { MobileCommandError } from '@genoffice/mobile-bridge/transport'
import type {
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanDraftSource,
  ScanPageSettingsPatch,
  ScanRotation90,
} from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomePrefsForTest, updateHomePrefs } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { SCAN_MLKIT_NOTICE_TIP_ID, ScanEnvProvider, type ScanEnv } from '../src/renderer/tools/scan'
import ScanFlowScreen, { prepareImportedPhoto } from '../src/renderer/tools/scan/ScanFlow'
import { resetOpenScanDraftRegistryForTest } from '../src/renderer/tools/scan/draftLockRegistry'
import { SCAN_OUTPUT_PREFS_KEY } from '../src/renderer/tools/scan/scanOutputPrefs'
import { readScanImageInfo } from '../src/renderer/tools/engine/scanOps'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ANDROID_CAP: ScanCapability = {
  platform: 'android',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: true,
  hasCamera: true,
}

const IOS16_CAP: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
  hasCamera: true,
}

const IOS15_CAP: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: false,
  usesMlKit: false,
  hasCamera: true,
}

const TINY_JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, 0x00, 0x10, 0x00, 0x0c, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11,
  0, 0xff, 0xd9,
])

function makeInMemoryDraftStore() {
  let draft: ScanDraftDetail | null = null
  let nextSeq = 1

  const ensureDraft = (defaultName?: string): ScanDraftDetail => {
    if (draft) return draft
    draft = {
      id: `draft-${nextSeq++}`,
      formatVersion: 1,
      name: defaultName ?? '스캔 2026-12-22 10-00',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      hidden: false,
      sources: [],
      pages: [],
      hasDamagedPages: false,
      damagedPageIds: [],
    }
    return draft
  }

  const addSourceAndPage = (
    origin: 'document-scanner' | 'photo',
    defaultName?: string,
  ): { source: ScanDraftSource; page: ScanDraftPage } => {
    const cur = ensureDraft(defaultName)
    const seq = nextSeq++
    const sid = `src-${seq}`
    const pid = `page-${seq}`
    const source: ScanDraftSource = {
      id: sid,
      file: `${sid}.jpg`,
      sha256: `sha-${sid}`,
      origin,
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
        width: 1000,
        height: 1400,
      },
    }
    const page: ScanDraftPage = {
      id: pid,
      sourceId: sid,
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
      width: 1000,
      height: 1400,
    }
    draft = {
      ...cur,
      sources: [...cur.sources, source],
      pages: [...cur.pages, page],
    }
    return { source, page }
  }

  const addSessionPagesToDraft = vi.fn(
    async (
      _h: HomeHost,
      payload: {
        readonly draftId?: string
        readonly sessionId: string
        readonly pageIds: readonly string[]
        readonly defaultName?: string
      },
    ) => {
      const addedSourceIds: string[] = []
      const addedPageIds: string[] = []
      for (const _pid of payload.pageIds) {
        const { source, page } = addSourceAndPage('document-scanner', payload.defaultName)
        addedSourceIds.push(source.id)
        addedPageIds.push(page.id)
      }
      return { draft: draft!, addedSourceIds, addedPageIds }
    },
  )

  const addPhotoToDraft = vi.fn(
    async (
      _h: HomeHost,
      payload: {
        readonly draftId?: string
        readonly bytes: Uint8Array
        readonly defaultName?: string
      },
    ) => {
      const { source, page } = addSourceAndPage('photo', payload.defaultName)
      return { draft: draft!, addedSourceIds: [source.id], addedPageIds: [page.id] }
    },
  )

  const openDraft = vi.fn(async (_h: HomeHost, _draftId: string) => ({
    lockToken: 'tok-mem',
    draft: draft!,
    ingestedFromIncoming: 0,
  }))

  const closeDraft = vi.fn(async () => ({ ok: true }))
  const deleteDraft = vi.fn(async () => ({ ok: true }))
  const renameDraft = vi.fn(async (_h: HomeHost, _draftId: string, name: string) => {
    draft = { ...draft!, name }
    return draft
  })
  const reorderPages = vi.fn(async (_h: HomeHost, _draftId: string, pageIds: readonly string[]) => {
    const byId = new Map(draft!.pages.map((p) => [p.id, p]))
    draft = { ...draft!, pages: pageIds.map((id) => byId.get(id)!).filter(Boolean) }
    return draft
  })
  const updatePageSettings = vi.fn(
    async (_h: HomeHost, _draftId: string, pageId: string, patch: ScanPageSettingsPatch) => {
      draft = {
        ...draft!,
        pages: draft!.pages.map((p) =>
          p.id === pageId
            ? {
                ...p,
                settings: {
                  ...p.settings,
                  ...(patch.rotation90 !== undefined ? { rotation90: patch.rotation90 } : {}),
                  ...(patch.fineRotation !== undefined ? { fineRotation: patch.fineRotation } : {}),
                  ...(patch.look !== undefined ? { look: patch.look } : {}),
                  ...(patch.quad !== undefined ? { quad: patch.quad } : {}),
                },
              }
            : p,
        ),
      }
      return draft
    },
  )
  const deletePages = vi.fn(async (_h: HomeHost, _draftId: string, pageIds: readonly string[]) => {
    const rm = new Set(pageIds)
    draft = { ...draft!, pages: draft!.pages.filter((p) => !rm.has(p.id)) }
    return draft
  })
  const thumbnailDraftPage = vi.fn(async (_h: HomeHost, _draftId: string, pageId: string) => ({
    bytesBase64: btoa(`t-${pageId}`),
    width: 200,
    height: 280,
  }))
  const renderDraftPage = vi.fn(async () => ({
    bytes: TINY_JPEG,
    cacheKey: 'ck-mem',
    diagnostics: {
      dewarpFailed: false,
      splitFailed: false,
      fingerOverText: false,
      possibleDuplicate: false,
      passthrough: true,
      width: 1000,
      height: 1400,
    },
  }))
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
      sessionId: payload.sessionId ?? 'staged-mem-sess',
      pageId: `staged-${payload.pageId}.jpg`,
      sizeBytes: TINY_JPEG.byteLength,
      cacheKey: `ck-staged-${payload.pageId}`,
      diagnostics: {
        dewarpFailed: false,
        splitFailed: false,
        fingerOverText: false,
        possibleDuplicate: false,
        passthrough: true,
        width: 1000,
        height: 1400,
      },
      flags: [] as const,
    }),
  )
  const recognizeDraftPage = vi.fn(async () => ({
    cacheKey: 'ocr-mem',
    cached: false,
    lines: [] as Array<{
      text: string
      box: { x0: number; y0: number; x1: number; y1: number }
      confidence?: number
    }>,
  }))

  return {
    getDraft: () => draft,
    env: {
      openDraft,
      closeDraft,
      deleteDraft,
      renameDraft,
      addSessionPagesToDraft,
      addPhotoToDraft,
      reorderPages,
      updatePageSettings,
      deletePages,
      thumbnailDraftPage,
      renderDraftPage,
      stageDraftJpegOutput,
      recognizeDraftPage,
    } satisfies Partial<ScanEnv>,
    spies: {
      openDraft,
      closeDraft,
      deleteDraft,
      renameDraft,
      addSessionPagesToDraft,
      addPhotoToDraft,
      reorderPages,
      updatePageSettings,
      deletePages,
      thumbnailDraftPage,
      renderDraftPage,
      stageDraftJpegOutput,
      recognizeDraftPage,
    },
  }
}

function makeFakeHost() {
  const toasts: string[] = []
  const openUntitledCopy = vi.fn(async () => true)
  const setAppPrefs = vi.fn(async (patch: Record<string, unknown>) => ({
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
    ...patch,
  }))
  const client = {
    transport: { invoke: vi.fn(async () => ({ ok: true })), listen: async () => () => {} },
    getAppPrefs: vi.fn(async () => ({
      lang: 'ko',
      theme: 'light',
      hwpDefaultFormat: 'hwpx',
      aiEnabled: false,
      tipsSeen: [],
    })),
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

  return { host, toasts, setAppPrefs, openUntitledCopy }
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

async function flush(ms = 15) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

async function waitUntil(pred: () => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (!pred() && Date.now() < deadline) {
    await flush(20)
  }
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
  window.localStorage.removeItem(SCAN_OUTPUT_PREFS_KEY)
})

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
})

describe('V2 ScanFlow UI and flows (draft-backed)', () => {
  it('shows Android first-use ML Kit notice once, records acceptance, launches scanner into a draft, and keeps draft on close', async () => {
    const { host, setAppPrefs } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host.client)
    const store = makeInMemoryDraftStore()
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-android',
      pages: [{ pageId: 'page-001.jpg', width: 1200, height: 1700, thumbBase64: 'AQID' }],
    }))
    const discardSession = vi.fn(async () => ({ ok: true }))

    mountScan(host, {
      ...store.env,
      checkCapability: async () => ANDROID_CAP,
      listDrafts: async () => [],
      launchScanner,
      discardSession,
    })
    await flush()

    // Entry opens scan home first; tapping [Document] shows the Android first-use ML Kit notice.
    clickEl(byTestId('scan-home-doc'))
    await flush()

    expect(byTestId('scan-notice-sheet')).not.toBeNull()
    expect(byTestId('scan-notice-text')?.textContent).toContain('Google ML Kit')
    expect(launchScanner).not.toHaveBeenCalled()

    clickEl(byTestId('scan-notice-start'))
    await flush()

    expect(setAppPrefs).toHaveBeenCalledWith(
      expect.objectContaining({ tipsSeen: expect.arrayContaining([SCAN_MLKIT_NOTICE_TIP_ID]) }),
    )
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(store.spies.addSessionPagesToDraft).toHaveBeenCalledTimes(1)
    // Temp OS scanner session is discarded immediately once copied into the draft.
    expect(discardSession).toHaveBeenCalledWith(host, 'sess-android')
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Closing review releases the lock and preserves the draft (does not delete it).
    clickEl(byTestId('scan-review-cancel'))
    await flush()
    expect(store.spies.closeDraft).toHaveBeenCalledTimes(1)
    expect(store.spies.deleteDraft).not.toHaveBeenCalled()
  })

  it('bypasses ML Kit completely when [Import from photos] is chosen on Android notice', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host.client)
    const store = makeInMemoryDraftStore()
    const launchScanner = vi.fn()
    const buildOutput = vi.fn(async (opts) => {
      expect(opts.ocrEnabled).toBe(false)
      return {
        ok: true as const,
        files: [
          { name: 'scan.pdf', mime: 'application/pdf' as const, bytes: new Uint8Array([1, 2]) },
        ],
      }
    })
    const photo = new File([TINY_JPEG], 'photo.jpg', { type: 'image/jpeg' })

    mountScan(host, {
      ...store.env,
      checkCapability: async () => ANDROID_CAP,
      listDrafts: async () => [],
      launchScanner,
      buildOutput,
      pickPhotos: async () => [photo],
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    clickEl(byTestId('scan-notice-import'))
    await flush()

    expect(launchScanner).not.toHaveBeenCalled()
    expect(store.spies.addPhotoToDraft).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()
    // OCR switch is disabled and text-only formats are disabled when ML Kit is bypassed.
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)
    expect(byTestId('scan-format-txt')).toHaveProperty('disabled', true)
    expect(byTestId('scan-format-md')).toHaveProperty('disabled', true)

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(buildOutput).toHaveBeenCalledTimes(1)
    expect(store.spies.recognizeDraftPage).not.toHaveBeenCalled()
    expect(byTestId('scan-result-sheet')).not.toBeNull()
  })

  it('skips ML Kit notice on iOS and shows iOS 15 English-only OCR hint', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-ios15',
      pages: [{ pageId: 'page-001.jpg', width: 1200, height: 1700, thumbBase64: '' }],
    }))

    mountScan(host, {
      ...store.env,
      checkCapability: async () => IOS15_CAP,
      listDrafts: async () => [],
      launchScanner,
      discardSession: async () => ({ ok: true }),
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    expect(byTestId('scan-notice-sheet')).toBeNull()
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')?.textContent).toContain('iOS 16 이상에서 한국어 글자 인식')
  })

  it('shows unavailable fallback for permission denied and supports photo import with OCR', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    const photo = new File([TINY_JPEG], 'doc.jpg', { type: 'image/jpeg' })

    mountScan(host, {
      ...store.env,
      checkCapability: async () => ({
        ...IOS16_CAP,
        scannerSupported: false,
        unavailableReason: 'permissionDenied',
      }),
      listDrafts: async () => [],
      pickPhotos: async () => [photo],
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    expect(byTestId('scan-unavailable-view')?.getAttribute('data-reason')).toBe('permissionDenied')
    clickEl(byTestId('scan-fallback-import'))
    await flush()

    expect(store.spies.addPhotoToDraft).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()
    // On-device OCR stays enabled for imported photos.
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', false)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', true)
  })

  it('supports reorder, rotate, delete, scan-more, format-OCR sync, and no-text refusal', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    let calls = 0
    const launchScanner = vi.fn(async () => {
      calls += 1
      return {
        sessionId: `sess-edit-${calls}`,
        pages:
          calls === 1
            ? [
                { pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: 'AQ==' },
                { pageId: 'page-002.jpg', width: 1000, height: 1400, thumbBase64: 'Ag==' },
              ]
            : [{ pageId: 'page-003.jpg', width: 1000, height: 1400, thumbBase64: 'Aw==' }],
      }
    })
    const buildOutput = vi.fn(async () => ({ ok: false as const, reason: 'no-text' as const }))

    mountScan(host, {
      ...store.env,
      checkCapability: async () => IOS16_CAP,
      listDrafts: async () => [],
      launchScanner,
      discardSession: async () => ({ ok: true }),
      buildOutput,
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(2)

    // Rotate page 0 -> 90 deg via draft bridge
    clickEl(byTestId('scan-page-rotate'))
    await flush()
    expect(byTestId('scan-thumb-0')?.querySelector('img')?.getAttribute('data-rot')).toBe('90')

    // Move page 0 right -> becomes page 1
    clickEl(byTestId('scan-page-move-next'))
    await flush()
    expect(byTestId('scan-thumb-1')?.getAttribute('aria-current')).toBe('true')

    // Scan more appends page 3 into the same draft
    clickEl(byTestId('scan-add-more'))
    await flush()
    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(3)

    // Delete selected page
    clickEl(byTestId('scan-page-delete'))
    await flush()
    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(2)

    // Format JPEG disables OCR switch
    clickEl(byTestId('scan-format-jpeg'))
    await flush()
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', false)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)

    // Format TXT forces OCR switch on + disabled, and no-text returns to review with notice
    clickEl(byTestId('scan-format-txt'))
    await flush()
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', true)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(byTestId('scan-review-error')?.textContent).toContain('글자를 찾지 못했습니다')
  })

  it('offers image-only PDF fallback when offline OCR model is not downloaded', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    let attempt = 0
    const buildOutput = vi.fn(async (opts) => {
      attempt += 1
      if (attempt === 1) return { ok: false as const, reason: 'offline-ocr' as const }
      expect(opts.ocrEnabled).toBe(false)
      return {
        ok: true as const,
        files: [
          { name: 'offline.pdf', mime: 'application/pdf' as const, bytes: new Uint8Array([9]) },
        ],
      }
    })

    mountScan(host, {
      ...store.env,
      checkCapability: async () => IOS16_CAP,
      listDrafts: async () => [],
      launchScanner: async () => ({
        sessionId: 'sess-off',
        pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
      }),
      discardSession: async () => ({ ok: true }),
      buildOutput,
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(byTestId('scan-offline-ocr-confirm')).not.toBeNull()

    // Confirm creating PDF without OCR
    const actionBtn = byTestId('scan-offline-ocr-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(actionBtn)
    await flush()
    expect(buildOutput).toHaveBeenCalledTimes(2)
    expect(byTestId('scan-result-sheet')).not.toBeNull()
  })

  it('handles result sheet Open/Save/Share without showing legacy discard confirm', async () => {
    const { host, openUntitledCopy, toasts } = makeFakeHost()
    const saveCopy = vi.fn(async () => ({ name: 'saved.pdf' }))
    const share = vi.fn(async () => ({ ok: true }))
    const onClose = vi.fn()

    mountScan(
      host,
      {
        initialPhase: 'result',
        initialCapability: IOS16_CAP,
        initialPages: [
          {
            id: 'p1',
            pageId: 'page-001.jpg',
            width: 1000,
            height: 1400,
            rotation: 0 as ScanRotation90,
            thumbBase64: '',
          },
        ],
        initialResults: [
          {
            name: 'scan.pdf',
            mime: 'application/pdf',
            bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
          },
        ],
        saveCopy,
        share,
      },
      onClose,
    )
    await flush()

    // Save shows saved toast
    clickEl(byTestId('scan-result-save'))
    await flush()
    expect(saveCopy).toHaveBeenCalledTimes(1)
    expect(toasts).toContain('저장했습니다.')

    // Share invokes share handler
    clickEl(byTestId('scan-result-share'))
    await flush()
    expect(share).toHaveBeenCalledTimes(1)

    // Open calls openUntitledCopy and closes flow
    clickEl(byTestId('scan-result-open'))
    await flush()
    expect(openUntitledCopy).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'pdf', name: 'scan.pdf' }),
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows offline scanner fallback when native scanner throws offlineModelRequired', async () => {
    const { host } = makeFakeHost()
    mountScan(host, {
      checkCapability: async () => IOS16_CAP,
      listDrafts: async () => [],
      launchScanner: async () => {
        throw new MobileCommandError({
          code: 'NETWORK_ERROR',
          messageKey: 'mobile.scan.offlineModelRequired',
          detail: 'module not installed',
        })
      },
    })
    await flush()
    clickEl(byTestId('scan-home-doc'))
    await flush()
    expect(byTestId('scan-unavailable-view')?.getAttribute('data-reason')).toBe('offlineScanner')
    expect(byTestId('scan-fallback-retry')).not.toBeNull()
  })

  it('does not relaunch scanner or close draft when parent re-renders with fresh host/onClose', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    const checkCapability = vi.fn(async () => IOS16_CAP)
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-stable',
      pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
    }))
    const env: ScanEnv = {
      ...store.env,
      checkCapability,
      listDrafts: async () => [],
      launchScanner,
      discardSession: async () => ({ ok: true }),
    }

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push({ root, container })

    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ScanEnvProvider value={env}>
            <ScanFlowScreen host={{ ...host }} onClose={() => undefined} />
          </ScanEnvProvider>
        </MobileLocaleProvider>,
      )
    })
    await flush()
    clickEl(byTestId('scan-home-doc'))
    await flush()
    expect(checkCapability).toHaveBeenCalledTimes(1)
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Re-render with fresh host and onClose identities (as ToolsTab / HomeScreen do on state updates).
    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ScanEnvProvider value={env}>
            <ScanFlowScreen host={{ ...host }} onClose={() => undefined} />
          </ScanEnvProvider>
        </MobileLocaleProvider>,
      )
    })
    await flush()
    expect(checkCapability).toHaveBeenCalledTimes(1)
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(store.spies.closeDraft).not.toHaveBeenCalled()
    expect(byTestId('scan-review-step')).not.toBeNull()
  })

  it('ignores stale cancelled or completed build results after Stop and immediate rebuild', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    type DeferredOutcome = {
      resolve: (
        v:
          | {
              ok: true
              files: { name: string; mime: 'application/pdf'; bytes: Uint8Array }[]
            }
          | { ok: false; reason: 'cancelled' },
      ) => void
      onProgress?: (stage: 'ocr' | 'build', done: number, total: number) => void
      signal?: AbortSignal
    }
    const runs: DeferredOutcome[] = []
    const buildOutput = vi.fn(
      (opts: {
        onProgress?: (stage: 'ocr' | 'build', done: number, total: number) => void
        signal?: AbortSignal
      }) =>
        new Promise<
          | {
              ok: true
              files: { name: string; mime: 'application/pdf'; bytes: Uint8Array }[]
            }
          | { ok: false; reason: 'cancelled' }
        >((resolve) => {
          runs.push({ resolve, onProgress: opts.onProgress, signal: opts.signal })
        }),
    )

    mountScan(host, {
      ...store.env,
      checkCapability: async () => IOS16_CAP,
      listDrafts: async () => [],
      launchScanner: async () => ({
        sessionId: 'sess-race',
        pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
      }),
      discardSession: async () => ({ ok: true }),
      buildOutput,
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    // Start first build.
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(runs).toHaveLength(1)
    expect(byTestId('scan-processing')).not.toBeNull()

    // Stop first build and return to review while run #1 promise is still pending.
    clickEl(byTestId('scan-stop-btn'))
    await flush()
    const confirmStop = byTestId('scan-stop-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(confirmStop)
    await flush()
    expect(runs[0]!.signal?.aborted).toBe(true)
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Immediately start second build.
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(runs).toHaveLength(2)
    expect(runs[1]!.signal?.aborted).toBe(false)
    expect(byTestId('scan-processing')).not.toBeNull()

    // Stale run #1 settles late with cancelled: must NOT overwrite run #2.
    act(() => {
      runs[0]!.onProgress?.('build', 1, 1)
      runs[0]!.resolve({ ok: false, reason: 'cancelled' })
    })
    await flush()
    expect(byTestId('scan-processing')).not.toBeNull()
    expect(byTestId('scan-review-step')).toBeNull()

    // Run #2 finishes cleanly -> result sheet opens with run #2's file.
    act(() => {
      runs[1]!.resolve({
        ok: true,
        files: [
          { name: 'second-run.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
        ],
      })
    })
    await flush()
    expect(byTestId('scan-result-sheet')?.textContent).toContain('second-run.pdf')
  })

  it('discards orphaned native session when ScanFlow closes before scanner launch resolves', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    let resolveLaunch!: (res: {
      sessionId: string
      pages: Array<{ pageId: string; width: number; height: number; thumbBase64: string }>
    }) => void
    const launchScanner = vi.fn(
      () =>
        new Promise<{
          sessionId: string
          pages: Array<{ pageId: string; width: number; height: number; thumbBase64: string }>
        }>((resolve) => {
          resolveLaunch = resolve
        }),
    )
    const discardSession = vi.fn(async () => ({ ok: true }))

    mountScan(host, {
      ...store.env,
      checkCapability: async () => IOS16_CAP,
      listDrafts: async () => [],
      launchScanner,
      discardSession,
    })
    await flush()
    clickEl(byTestId('scan-home-doc'))
    await flush()
    expect(launchScanner).toHaveBeenCalledTimes(1)

    // Unmount ScanFlow before the scanner returns.
    const mounted = roots.pop()!
    act(() => mounted.root.unmount())
    mounted.container.remove()

    act(() => {
      resolveLaunch({
        sessionId: 'sess-orphan-launch',
        pages: [{ pageId: 'page-001.jpg', width: 800, height: 1200, thumbBase64: '' }],
      })
    })
    await flush()

    expect(discardSession).toHaveBeenCalledWith(host, 'sess-orphan-launch')
    expect(store.spies.addSessionPagesToDraft).not.toHaveBeenCalled()
  })

  it('re-encodes small imported JPEGs via canvas when EXIF orientation is not 1', async () => {
    const makeExifJpeg = (width: number, height: number, orientation: number) =>
      new Uint8Array([
        0xff,
        0xd8,
        0xff,
        0xe1,
        0x00,
        0x22,
        0x45,
        0x78,
        0x69,
        0x66,
        0x00,
        0x00,
        0x49,
        0x49,
        0x2a,
        0x00,
        0x08,
        0x00,
        0x00,
        0x00,
        0x01,
        0x00,
        0x12,
        0x01,
        0x03,
        0x00,
        0x01,
        0x00,
        0x00,
        0x00,
        orientation & 0xff,
        0x00,
        0x00,
        0x00,
        0x00,
        0x00,
        0x00,
        0x00,
        0xff,
        0xc0,
        0x00,
        0x11,
        8,
        (height >> 8) & 0xff,
        height & 0xff,
        (width >> 8) & 0xff,
        width & 0xff,
        3,
        1,
        0x11,
        0,
        2,
        0x11,
        0,
        3,
        0x11,
        0,
        0xff,
        0xd9,
      ])

    const rotatedRaw = makeExifJpeg(400, 300, 6)
    const uprightRaw = makeExifJpeg(400, 300, 1)
    expect(readScanImageInfo(rotatedRaw)?.orientation).toBe(6)
    expect(readScanImageInfo(uprightRaw)?.orientation).toBe(1)

    const bakedBytes = Uint8Array.from([0xff, 0xd8, 0xaa, 0xbb, 0xff, 0xd9])
    const origCreateImageBitmap = (globalThis as { createImageBitmap?: unknown }).createImageBitmap
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob
    const drawImage = vi.fn()
    const toBlob = vi.fn((cb: BlobCallback, type?: string, quality?: number) => {
      cb(
        new Blob([quality === 0.88 ? bakedBytes : new Uint8Array([1, 2])], {
          type: type ?? 'image/jpeg',
        }),
      )
    })
    ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = vi.fn(async () => ({
      width: 300,
      height: 400,
      close: vi.fn(),
    }))
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ({ drawImage }) as unknown as CanvasRenderingContext2D,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = toBlob

    try {
      const rotatedRes = await prepareImportedPhoto(
        new File([rotatedRaw], 'rotated.jpg', { type: 'image/jpeg' }),
      )
      expect(rotatedRes.bytes).toEqual(bakedBytes)
      expect(rotatedRes.width).toBe(300)
      expect(rotatedRes.height).toBe(400)

      const uprightRes = await prepareImportedPhoto(
        new File([uprightRaw], 'upright.jpg', { type: 'image/jpeg' }),
      )
      expect(uprightRes.bytes).toEqual(uprightRaw)
    } finally {
      ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = origCreateImageBitmap
      HTMLCanvasElement.prototype.getContext = origGetContext
      HTMLCanvasElement.prototype.toBlob = origToBlob
    }
  })

  it('closes review immediately without discard confirmation while keeping draft persisted', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    const onClose = vi.fn()

    mountScan(
      host,
      {
        ...store.env,
        checkCapability: async () => IOS16_CAP,
        listDrafts: async () => [],
        launchScanner: async () => ({
          sessionId: 'sess-review-back',
          pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
        }),
        discardSession: async () => ({ ok: true }),
      },
      onClose,
    )
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    // Back from review releases lock, keeps draft, and returns to scan home; Back on home closes.
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(byTestId('scan-discard-confirm')).toBeNull()
    expect(byTestId('scan-discard-draft-confirm')).toBeNull()
    expect(store.spies.closeDraft).toHaveBeenCalledTimes(1)
    expect(store.spies.deleteDraft).not.toHaveBeenCalled()
    expect(byTestId('scan-home-step')).not.toBeNull()
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows offline OCR model guidance instead of generic failure for .txt and .md formats', async () => {
    const { host } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    const buildOutput = vi.fn(async () => ({ ok: false as const, reason: 'offline-ocr' as const }))

    mountScan(host, {
      ...store.env,
      checkCapability: async () => IOS16_CAP,
      listDrafts: async () => [],
      launchScanner: async () => ({
        sessionId: 'sess-txt-offline',
        pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
      }),
      discardSession: async () => ({ ok: true }),
      buildOutput,
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    for (const fmtId of ['scan-format-txt', 'scan-format-md'] as const) {
      clickEl(byTestId(fmtId))
      await flush()
      clickEl(byTestId('scan-review-create'))
      await flush()

      expect(byTestId('scan-offline-ocr-confirm')).toBeNull()
      const errText = byTestId('scan-review-error')?.textContent ?? ''
      expect(errText).toContain('글자 인식 모델을 내려받기 위해 인터넷이 필요')
      expect(errText).not.toContain('스캔 파일을 만들지 못했습니다')
    }
  })

  it('stages multi-page JPEG exports on disk from draft storage and zips them via native path export', async () => {
    const { host, toasts } = makeFakeHost()
    const store = makeInMemoryDraftStore()
    const exportPagesZip = vi.fn(async () => ({ name: 'scan.zip' }))
    const saveCopy = vi.fn(async () => ({ name: 'scan.zip' }))
    const share = vi.fn(async () => ({ ok: true }))

    mountScan(host, {
      ...store.env,
      checkCapability: async () => IOS16_CAP,
      listDrafts: async () => [],
      launchScanner: async () => ({
        sessionId: 'sess-zip-draft',
        pages: [
          { pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' },
          { pageId: 'page-002.jpg', width: 1000, height: 1400, thumbBase64: '' },
        ],
      }),
      discardSession: async () => ({ ok: true }),
      exportPagesZip,
      saveCopy,
      share,
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    clickEl(byTestId('scan-format-jpeg'))
    await flush()
    clickEl(byTestId('scan-review-create'))
    await flush()

    expect(store.spies.stageDraftJpegOutput).toHaveBeenCalledTimes(2)
    expect(store.spies.renderDraftPage).not.toHaveBeenCalled()
    expect(byTestId('scan-result-sheet')).not.toBeNull()

    clickEl(byTestId('scan-result-zip-save'))
    await waitUntil(() => exportPagesZip.mock.calls.length > 0)
    expect(exportPagesZip).toHaveBeenCalledWith(
      host,
      expect.objectContaining({ sessionId: 'staged-mem-sess', mode: 'save' }),
    )
    expect(saveCopy).not.toHaveBeenCalled()
    expect(toasts).toContain('저장했습니다.')

    // Dismiss post-export delete prompt (Keep)
    await waitUntil(() => byTestId('scan-delete-after-export-confirm') !== null)
    clickEl(byTestId('scan-delete-after-export-confirm')?.querySelectorAll('button')[0] ?? null)
    await flush()

    clickEl(byTestId('scan-result-zip-share'))
    await waitUntil(() => exportPagesZip.mock.calls.length > 1)
    expect(exportPagesZip).toHaveBeenLastCalledWith(
      host,
      expect.objectContaining({ sessionId: 'staged-mem-sess', mode: 'share' }),
    )
    expect(share).not.toHaveBeenCalled()
  })

  it('launches scanner without maxPages and forwards preferredLangs to draft OCR', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_NOTICE_TIP_ID] }, host.client)
    const store = makeInMemoryDraftStore()
    store.spies.recognizeDraftPage.mockResolvedValue({
      cacheKey: 'ocr-1',
      cached: false,
      lines: [
        {
          text: 'Hello',
          box: { x0: 0.1, y0: 0.7, x1: 0.5, y1: 0.8 },
          confidence: 0.95,
        },
      ],
    })
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-langs',
      pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
    }))

    mountScan(host, {
      ...store.env,
      checkCapability: async () => ANDROID_CAP,
      listDrafts: async () => [],
      launchScanner,
      discardSession: async () => ({ ok: true }),
    })
    await flush()

    clickEl(byTestId('scan-home-doc'))
    await flush()

    expect(launchScanner).toHaveBeenCalledWith(host, {})
    clickEl(byTestId('scan-add-more'))
    await flush()
    expect(launchScanner).toHaveBeenLastCalledWith(host, {})

    clickEl(byTestId('scan-format-txt'))
    await flush()
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(store.spies.recognizeDraftPage).toHaveBeenCalledWith(
      host,
      store.getDraft()!.id,
      store.getDraft()!.pages[0]!.id,
      ['ko-KR', 'en-US'],
    )
  })
})
