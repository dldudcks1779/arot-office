import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type {
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanDraftSource,
  ScanDraftSummary,
} from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { HomeAppLayer } from '../src/renderer/home/HomeAppLayer'
import { resetIncomingForTest } from '../src/renderer/home/incoming'
import {
  PDF_TOOLS_ID,
  resetHomePrefsForTest,
  updateHomePrefs,
} from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import {
  SCAN_MLKIT_DECLINED_TIP_ID,
  SCAN_MLKIT_NOTICE_TIP_ID,
  ScanEnvProvider,
  type ScanEnv,
} from '../src/renderer/tools/scan'
import ScanFlowScreen from '../src/renderer/tools/scan/ScanFlow'
import {
  canShowScanHomeBookAction,
  SCAN_HOME_BOOK_CAMERA_READY,
} from '../src/renderer/tools/scan/ScanHomeStep'
import {
  registerOpenScanDraft,
  resetOpenScanDraftRegistryForTest,
} from '../src/renderer/tools/scan/draftLockRegistry'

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

const TINY_JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, 0x00, 0x10, 0x00, 0x0c, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11,
  0, 0xff, 0xd9,
])

function makeSummary(id: string, overrides?: Partial<ScanDraftSummary>): ScanDraftSummary {
  return {
    id,
    formatVersion: 1,
    name: overrides?.name ?? `스캔 묶음 ${id}`,
    pageCount: overrides?.pageCount ?? 3,
    createdAt: overrides?.createdAt ?? 1_700_000_000_000,
    updatedAt: overrides?.updatedAt ?? 1_700_000_120_000,
    exportedAt: overrides?.exportedAt,
    firstPageId: overrides?.firstPageId ?? `p-${id}-1`,
    thumbBase64: overrides?.thumbBase64 ?? btoa(`thumb-${id}`),
    isOpen: overrides?.isOpen ?? false,
    unsupportedVersion: overrides?.unsupportedVersion ?? false,
    damaged: overrides?.damaged ?? false,
  }
}

function makeDraftDetail(id: string, name = `스캔 묶음 ${id}`): ScanDraftDetail {
  const source: ScanDraftSource = {
    id: `src-${id}`,
    file: `src-${id}.jpg`,
    sha256: `sha-${id}`,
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
      width: 1000,
      height: 1400,
    },
  }
  const page: ScanDraftPage = {
    id: `p-${id}-1`,
    sourceId: source.id,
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
  return {
    id,
    formatVersion: 1,
    name,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_120_000,
    hidden: false,
    sources: [source],
    pages: [page],
    hasDamagedPages: false,
    damagedPageIds: [],
  }
}

function makeFakeHost() {
  const toasts: string[] = []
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
    return { ...storedPrefs }
  })
  const client = {
    transport: { invoke: vi.fn(async () => ({ ok: true })), listen: async () => () => {} },
    getAppPrefs: vi.fn(async () => ({ ...storedPrefs })),
    setAppPrefs,
    consumePendingOpenIntent: vi.fn(async () => null),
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
    openUntitledCopy: vi.fn(async () => true),
  } as unknown as HomeHost

  return { host, toasts, setAppPrefs }
}

const roots: Array<{ root: Root; container: HTMLElement }> = []

function mount(node: React.ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => {
    root.render(<MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>)
  })
  return container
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
  resetIncomingForTest()
})

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  resetIncomingForTest()
})

describe('scan home screen and draft list', () => {
  it('renders scan home actions, empty state, and shows [Book] according to bookAvailability', async () => {
    const { host } = makeFakeHost()
    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => ANDROID_CAP,
          listDrafts: async () => [],
        }}
      >
        <ScanFlowScreen host={host} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()

    expect(byTestId('scan-home-step')).not.toBeNull()
    expect(byTestId('scan-home-doc')).not.toBeNull()
    expect(byTestId('scan-home-photos')).not.toBeNull()
    expect(byTestId('scan-home-empty')).not.toBeNull()
    // Book camera bridge is wired: Android with camera shows [Book] via bookAvailability.
    expect(SCAN_HOME_BOOK_CAMERA_READY).toBe(true)
    expect(byTestId('scan-home-book')).not.toBeNull()
  })

  it('controls [Book] visibility from one gate across Android, iOS flag, and camera capability', () => {
    const onBook = vi.fn()
    expect(canShowScanHomeBookAction(ANDROID_CAP, onBook)).toBe(true)
    expect(canShowScanHomeBookAction(ANDROID_CAP, onBook, { bookCameraReady: false })).toBe(false)
    expect(canShowScanHomeBookAction(ANDROID_CAP, onBook, { bookCameraReady: true })).toBe(true)
    expect(
      canShowScanHomeBookAction({ ...ANDROID_CAP, hasCamera: false }, onBook, {
        bookCameraReady: true,
      }),
    ).toBe(false)
    expect(canShowScanHomeBookAction(IOS16_CAP, onBook, { bookCameraReady: true })).toBe(false)
    expect(
      canShowScanHomeBookAction(IOS16_CAP, onBook, { bookCameraReady: true, bookScanIos: true }),
    ).toBe(true)
    expect(canShowScanHomeBookAction(ANDROID_CAP, undefined, { bookCameraReady: true })).toBe(false)
  })

  it('lists drafts with thumbnail, count, modified time, exported badge, opens review, and deletes via row menu confirm', async () => {
    const { host, toasts } = makeFakeHost()
    let drafts: ScanDraftSummary[] = [
      makeSummary('d1', { name: '수학 학습지', pageCount: 4, exportedAt: 1_700_000_200_000 }),
      makeSummary('d2', { name: '가정통신문', pageCount: 1 }),
    ]
    const listDrafts = vi.fn(async () => drafts)
    const openDraft = vi.fn(async (_h: HomeHost, id: string) => ({
      lockToken: `tok-${id}`,
      draft: makeDraftDetail(id, drafts.find((d) => d.id === id)?.name),
      ingestedFromIncoming: 0,
    }))
    const deleteDraft = vi.fn(async (_h: HomeHost, id: string) => {
      drafts = drafts.filter((d) => d.id !== id)
      return { ok: true }
    })
    const thumbnailDraftPage = vi.fn(async () => ({
      bytesBase64: btoa('thumb'),
      width: 100,
      height: 140,
    }))

    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => IOS16_CAP,
          listDrafts,
          openDraft,
          closeDraft: async () => ({ ok: true }),
          deleteDraft,
          thumbnailDraftPage,
        }}
      >
        <ScanFlowScreen host={host} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()

    const row1 = byTestId('scan-draft-row-d1')
    const row2 = byTestId('scan-draft-row-d2')
    expect(row1?.textContent).toContain('수학 학습지')
    expect(row1?.textContent).toContain('4쪽')
    expect(byTestId('scan-draft-exported-d1')).not.toBeNull()
    expect(row1?.querySelector('img')?.getAttribute('src')).toContain('data:image/jpeg;base64,')

    expect(row2?.textContent).toContain('가정통신문')
    expect(byTestId('scan-draft-exported-d2')).toBeNull()

    // Open row menu for d2 -> Delete -> Cancel keeps it
    clickEl(byTestId('scan-draft-menu-d2'))
    await flush()
    clickEl(byTestId('scan-draft-menu-delete'))
    await flush()
    expect(byTestId('scan-draft-delete-confirm')).not.toBeNull()
    const cancelBtn = byTestId('scan-draft-delete-confirm')?.querySelectorAll('button')[0] ?? null
    clickEl(cancelBtn)
    await flush()
    expect(deleteDraft).not.toHaveBeenCalled()
    expect(byTestId('scan-draft-row-d2')).not.toBeNull()

    // Open row menu for d2 -> Delete -> Confirm permanently deletes it
    clickEl(byTestId('scan-draft-menu-d2'))
    await flush()
    clickEl(byTestId('scan-draft-menu-delete'))
    await flush()
    const confirmBtn = byTestId('scan-draft-delete-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(confirmBtn)
    await flush()
    expect(deleteDraft).toHaveBeenCalledWith(host, 'd2')
    expect(byTestId('scan-draft-row-d2')).toBeNull()
    expect(toasts.some((m) => m.includes('지웠'))).toBe(true)

    // Clicking d1 opens its review screen
    clickEl(byTestId('scan-draft-open-d1'))
    await flush()
    expect(openDraft).toHaveBeenCalledWith(host, 'd1', expect.any(Object))
    expect(byTestId('scan-review-step')).not.toBeNull()
  })

  it('focuses an already-open draft instead of opening a duplicate view', async () => {
    const { host, toasts } = makeFakeHost()
    const focusHandler = vi.fn()
    const unregister = registerOpenScanDraft('d-live', focusHandler)
    const openDraft = vi.fn()
    const onFocusExistingDraft = vi.fn()
    try {
      mount(
        <ScanEnvProvider
          value={{
            checkCapability: async () => IOS16_CAP,
            listDrafts: async () => [makeSummary('d-live', { isOpen: true })],
            openDraft,
            onFocusExistingDraft,
          }}
        >
          <ScanFlowScreen host={host} onClose={vi.fn()} />
        </ScanEnvProvider>,
      )
      await flush()

      clickEl(byTestId('scan-draft-open-d-live'))
      await flush()

      expect(focusHandler).toHaveBeenCalledTimes(1)
      expect(onFocusExistingDraft).toHaveBeenCalledWith('d-live')
      expect(openDraft).not.toHaveBeenCalled()
      expect(toasts.some((m) => m.includes('이미 열려 있는'))).toBe(true)
    } finally {
      unregister()
    }
  })

  it('for Android users who declined Google scanner notice: [Document] imports photos and [Book] works with OCR off', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_DECLINED_TIP_ID] }, host.client)

    const launchScanner = vi.fn()
    const onScanBook = vi.fn()
    const addPhotoToDraft = vi.fn(async () => ({
      draft: makeDraftDetail('d-photo', '사진 스캔'),
      addedSourceIds: ['src-d-photo'],
      addedPageIds: ['p-d-photo-1'],
    }))
    const photo = new File([TINY_JPEG], 'page.jpg', { type: 'image/jpeg' })

    const env: ScanEnv = {
      checkCapability: async () => ANDROID_CAP,
      listDrafts: async () => [],
      launchScanner,
      onScanBook,
      bookCameraReady: true,
      pickPhotos: async () => [photo],
      addPhotoToDraft,
      openDraft: async () => ({
        lockToken: 'tok-p',
        draft: makeDraftDetail('d-photo', '사진 스캔'),
        ingestedFromIncoming: 0,
      }),
      closeDraft: async () => ({ ok: true }),
      thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
    }

    mount(
      <ScanEnvProvider value={env}>
        <ScanFlowScreen host={host} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()

    // [Book] is still usable with OCR off (mlKitBypassed: true)
    expect(byTestId('scan-home-book')).not.toBeNull()
    clickEl(byTestId('scan-home-book'))
    await flush()
    expect(onScanBook).toHaveBeenCalledWith({ mlKitBypassed: true })

    // [Document] routes straight to photo import without launching OS scanner or notice sheet
    clickEl(byTestId('scan-home-doc'))
    await flush()
    expect(byTestId('scan-notice-sheet')).toBeNull()
    expect(launchScanner).not.toHaveBeenCalled()
    expect(addPhotoToDraft).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', false)
  })

  it('records decline when user chooses [Import from photos] from Android notice sheet', async () => {
    const { host, setAppPrefs } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host.client)
    const photo = new File([TINY_JPEG], 'p.jpg', { type: 'image/jpeg' })
    const addPhotoToDraft = vi.fn(async () => ({
      draft: makeDraftDetail('d-dec'),
      addedSourceIds: ['src-d-dec'],
      addedPageIds: ['p-d-dec-1'],
    }))

    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => ANDROID_CAP,
          listDrafts: async () => [],
          pickPhotos: async () => [photo],
          addPhotoToDraft,
          openDraft: async () => ({
            lockToken: 'tok-dec',
            draft: makeDraftDetail('d-dec'),
            ingestedFromIncoming: 0,
          }),
          closeDraft: async () => ({ ok: true }),
          thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
        }}
      >
        <ScanFlowScreen host={host} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()

    // First tap on [Document] shows the ML Kit notice sheet
    clickEl(byTestId('scan-home-doc'))
    await flush()
    expect(byTestId('scan-notice-sheet')).not.toBeNull()

    // Declining via [Import from photos] records SCAN_MLKIT_DECLINED_TIP_ID (not accepted)
    clickEl(byTestId('scan-notice-import'))
    await flush()
    expect(setAppPrefs).toHaveBeenCalledWith(
      expect.objectContaining({
        tipsSeen: expect.arrayContaining([SCAN_MLKIT_DECLINED_TIP_ID]),
      }),
    )
    expect(setAppPrefs).not.toHaveBeenCalledWith(
      expect.objectContaining({
        tipsSeen: expect.arrayContaining([SCAN_MLKIT_NOTICE_TIP_ID]),
      }),
    )
  })

  it('opens scan home screen when app icon shortcut "scan" arrives via HomeAppLayer', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ firstRunDone: true, editorsOff: [] }, host.client)

    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => IOS16_CAP,
          listDrafts: async () => [],
        }}
      >
        <HomeAppLayer host={host} screen="home" activeDoc={null} mode="view" />
      </ScanEnvProvider>,
    )
    await flush()
    expect(byTestId('scan-home-step')).toBeNull()

    // Simulate native shortcut delivery
    act(() => {
      ;(window as { __ieumPendingShortcut?: unknown }).__ieumPendingShortcut = {
        action: 'scan',
        seq: 1,
      }
      window.dispatchEvent(new CustomEvent('ieum:shortcut', { detail: { action: 'scan', seq: 1 } }))
    })
    // Wait for lazy ScanFlow chunk load
    const deadline = Date.now() + 5000
    while (!byTestId('scan-home-step') && Date.now() < deadline) {
      await flush(25)
    }
    expect(byTestId('scan-home-step')).not.toBeNull()

    // Close scan flow; re-announcing the same seq must NOT reopen it
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(byTestId('scan-home-step')).toBeNull()

    act(() => {
      ;(window as { __ieumPendingShortcut?: unknown }).__ieumPendingShortcut = {
        action: 'scan',
        seq: 1,
      }
      window.dispatchEvent(new CustomEvent('ieum:shortcut', { detail: { action: 'scan', seq: 1 } }))
    })
    await flush(50)
    expect(byTestId('scan-home-step')).toBeNull()
  })

  it('shows a short toast when app icon "scan" shortcut arrives while PDF tools are turned off', async () => {
    const { host, toasts } = makeFakeHost()
    await updateHomePrefs({ firstRunDone: true, editorsOff: [PDF_TOOLS_ID] }, host.client)

    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => IOS16_CAP,
          listDrafts: async () => [],
        }}
      >
        <HomeAppLayer host={host} screen="home" activeDoc={null} mode="view" />
      </ScanEnvProvider>,
    )
    await flush()

    act(() => {
      ;(window as { __ieumPendingShortcut?: unknown }).__ieumPendingShortcut = {
        action: 'scan',
        seq: 1,
      }
      window.dispatchEvent(new CustomEvent('ieum:shortcut', { detail: { action: 'scan', seq: 1 } }))
    })
    await flush(50)

    expect(byTestId('scan-home-step')).toBeNull()
    expect(toasts.some((msg) => msg.includes('PDF 도구'))).toBe(true)
  })

  it('shows Android ML Kit notice first for undecided users on [Book] and [Import from photos], then resumes the original action', async () => {
    const { host, setAppPrefs } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host.client)
    setAppPrefs.mockClear()

    const onScanBook = vi.fn()
    const photo = new File([TINY_JPEG], 'undecided.jpg', { type: 'image/jpeg' })
    const addPhotoToDraft = vi.fn(async () => ({
      draft: makeDraftDetail('d-undecided'),
      addedSourceIds: ['src-u'],
      addedPageIds: ['p-u-1'],
    }))

    // 1. Undecided Android user taps [Book] -> shows notice first; Cancel records neither accept nor decline
    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => ANDROID_CAP,
          listDrafts: async () => [],
          onScanBook,
          bookCameraReady: true,
        }}
      >
        <ScanFlowScreen host={host} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()

    clickEl(byTestId('scan-home-book'))
    await flush()
    expect(byTestId('scan-notice-sheet')).not.toBeNull()
    expect(onScanBook).not.toHaveBeenCalled()
    expect(setAppPrefs).not.toHaveBeenCalled()

    clickEl(byTestId('scan-notice-cancel'))
    await flush()
    expect(byTestId('scan-notice-sheet')).toBeNull()
    expect(setAppPrefs).not.toHaveBeenCalled()

    // Tap [Book] again -> accept -> records notice accepted and resumes [Book] with OCR enabled (mlKitBypassed: false)
    clickEl(byTestId('scan-home-book'))
    await flush()
    expect(byTestId('scan-notice-sheet')).not.toBeNull()
    clickEl(byTestId('scan-notice-start'))
    await flush()
    expect(setAppPrefs).toHaveBeenCalledWith(
      expect.objectContaining({ tipsSeen: expect.arrayContaining([SCAN_MLKIT_NOTICE_TIP_ID]) }),
    )
    expect(onScanBook).toHaveBeenCalledWith({ mlKitBypassed: false })

    // 2. Fresh undecided Android user taps [Book] -> declines -> records declined and resumes [Book] with OCR off
    for (const { root, container } of roots.splice(0)) {
      act(() => root.unmount())
      container.remove()
    }
    resetHomePrefsForTest()
    const { host: host2, setAppPrefs: setAppPrefs2 } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host2.client)
    const onScanBook2 = vi.fn()
    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => ANDROID_CAP,
          listDrafts: async () => [],
          onScanBook: onScanBook2,
          bookCameraReady: true,
        }}
      >
        <ScanFlowScreen host={host2} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()
    clickEl(byTestId('scan-home-book'))
    await flush()
    expect(byTestId('scan-notice-sheet')).not.toBeNull()
    clickEl(byTestId('scan-notice-import'))
    await flush()
    expect(setAppPrefs2).toHaveBeenCalledWith(
      expect.objectContaining({ tipsSeen: expect.arrayContaining([SCAN_MLKIT_DECLINED_TIP_ID]) }),
    )
    expect(onScanBook2).toHaveBeenCalledWith({ mlKitBypassed: true })

    // 3. Fresh undecided Android user taps [Import from photos] -> shows notice -> accepts -> imports photo with OCR enabled
    for (const { root, container } of roots.splice(0)) {
      act(() => root.unmount())
      container.remove()
    }
    resetHomePrefsForTest()
    const { host: host3, setAppPrefs: setAppPrefs3 } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host3.client)
    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => ANDROID_CAP,
          listDrafts: async () => [],
          pickPhotos: async () => [photo],
          addPhotoToDraft,
          openDraft: async () => ({
            lockToken: 'tok-u',
            draft: makeDraftDetail('d-undecided'),
            ingestedFromIncoming: 0,
          }),
          closeDraft: async () => ({ ok: true }),
          thumbnailDraftPage: async () => ({ bytesBase64: '', width: 100, height: 140 }),
        }}
      >
        <ScanFlowScreen host={host3} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()
    clickEl(byTestId('scan-home-photos'))
    await flush()
    expect(byTestId('scan-notice-sheet')).not.toBeNull()
    expect(addPhotoToDraft).not.toHaveBeenCalled()

    clickEl(byTestId('scan-notice-start'))
    await flush()
    expect(setAppPrefs3).toHaveBeenCalledWith(
      expect.objectContaining({ tipsSeen: expect.arrayContaining([SCAN_MLKIT_NOTICE_TIP_ID]) }),
    )
    expect(addPhotoToDraft).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', false)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', true)
  })

  it('shows a short busy error toast and keeps the row when deleting a locked or capturing draft fails', async () => {
    const { host, toasts } = makeFakeHost()
    const deleteDraft = vi.fn(async () => {
      throw new MobileCommandError({
        code: 'INVALID_ARGUMENT',
        messageKey: 'mobile.scan.draftBusy',
        detail: 'd-busy',
      })
    })

    mount(
      <ScanEnvProvider
        value={{
          checkCapability: async () => IOS16_CAP,
          listDrafts: async () => [makeSummary('d-busy', { name: '촬영 중 묶음' })],
          deleteDraft,
        }}
      >
        <ScanFlowScreen host={host} onClose={vi.fn()} />
      </ScanEnvProvider>,
    )
    await flush()

    clickEl(byTestId('scan-draft-menu-d-busy'))
    await flush()
    clickEl(byTestId('scan-draft-menu-delete'))
    await flush()
    const confirmBtn = byTestId('scan-draft-delete-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(confirmBtn)
    await flush()

    expect(deleteDraft).toHaveBeenCalledWith(host, 'd-busy')
    expect(byTestId('scan-draft-row-d-busy')).not.toBeNull()
    expect(toasts.some((m) => m.includes('열려 있거나 촬영 중인'))).toBe(true)
  })
})
