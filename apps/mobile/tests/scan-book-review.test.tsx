import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type {
  BookCameraLaunchOptions,
  BookCameraLaunchResult,
  ScanCapability,
  ScanDraftDetail,
  ScanDraftIngestResult,
  ScanDraftPage,
  ScanDraftSource,
  ScanLook,
  ScanPageFlag,
  ScanPagePart,
  ScanPageSettingsPatch,
  ScanRenderDiagnostics,
  ScanRotation90,
  ScanSourceSettings,
} from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomePrefsForTest, updateHomePrefs } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import {
  SCAN_MLKIT_DECLINED_TIP_ID,
  SCAN_MLKIT_NOTICE_TIP_ID,
  ScanEnvProvider,
  type ScanEnv,
} from '../src/renderer/tools/scan'
import ScanFlowScreen from '../src/renderer/tools/scan/ScanFlow'
import { resetOpenScanDraftRegistryForTest } from '../src/renderer/tools/scan/draftLockRegistry'
import { openBookCamera } from '../src/renderer/tools/scan/openBookCamera'
import { resolvePageFlags } from '../src/renderer/tools/scan/ScanPageFlagBadge'
import { clampSplitLine } from '../src/renderer/tools/scan/ScanSplitLineOverlay'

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

function makeSource(id: string, overrides?: Partial<ScanSourceSettings>): ScanDraftSource {
  return {
    id,
    file: `${id}.jpg`,
    sha256: `sha-${id}`,
    origin: overrides?.kind === 'book' ? 'book-camera' : 'document-scanner',
    settings: {
      formatVersion: 1,
      kind: overrides?.kind ?? 'document',
      layout: overrides?.layout ?? 'single',
      split: overrides?.split ?? null,
      finger: overrides?.finger ?? false,
      order: overrides?.order ?? 'left-first',
    },
    diagnostics: {
      dewarpFailed: false,
      splitFailed: false,
      fingerOverText: false,
      possibleDuplicate: false,
      width: 1600,
      height: 1200,
    },
  }
}

function makePage(
  id: string,
  sourceId: string,
  overrides?: {
    part?: ScanPagePart
    look?: ScanLook
    rotation90?: ScanRotation90
    fineRotation?: number
    flags?: readonly ScanPageFlag[]
    damaged?: boolean
  },
): ScanDraftPage {
  const part = overrides?.part ?? 'whole'
  return {
    id,
    sourceId,
    part,
    settings: {
      formatVersion: 1,
      part,
      quad: null,
      fineRotation: overrides?.fineRotation ?? 0,
      rotation90: overrides?.rotation90 ?? 0,
      look: overrides?.look ?? 'original',
    },
    flags: overrides?.flags ?? [],
    damaged: overrides?.damaged ?? false,
    width: 1000,
    height: 1400,
  }
}

function makeDraft(
  id: string,
  sources: readonly ScanDraftSource[],
  pages: readonly ScanDraftPage[],
): ScanDraftDetail {
  return {
    id,
    formatVersion: 1,
    name: '책 스캔 묶음',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    hidden: false,
    sources,
    pages,
    hasDamagedPages: false,
    damagedPageIds: [],
  }
}

/**
 * Stateful in-memory draft store mirroring `draft_store.rs::update_source_settings`:
 * preserves surviving page look/rotation, upgrades Document->Book `original` to `clear`,
 * gives newly created pages the source's default look, and prunes dropped pages' OCR cache.
 */
function makeBookDraftEnv(
  initial: ScanDraftDetail,
  options?: {
    readonly diagnosticsForPage?: (
      page: ScanDraftPage,
      source: ScanDraftSource,
    ) => Partial<ScanRenderDiagnostics>
    readonly bookLaunch?: (opts?: BookCameraLaunchOptions) => Promise<BookCameraLaunchResult>
    readonly onIngest?: (
      draft: ScanDraftDetail,
      draftId: string,
    ) => { nextDraft: ScanDraftDetail; addedPageIds: string[]; ingestedSources: number }
  },
) {
  let current: ScanDraftDetail = initial
  let nextPageSeq = 100
  const ocrCacheByPageId = new Map<string, string[]>()
  for (const p of initial.pages) {
    ocrCacheByPageId.set(p.id, [`cached text for ${p.id}`])
  }

  const openDraft = vi.fn(async () => ({
    lockToken: 'tok-book',
    draft: current,
    ingestedFromIncoming: 0,
  }))
  const closeDraft = vi.fn(async () => ({ ok: true }))
  const computeDiagnostics = (page: ScanDraftPage, source: ScanDraftSource) => {
    const custom = options?.diagnosticsForPage
      ? options.diagnosticsForPage(page, source)
      : undefined
    const diagnostics: ScanRenderDiagnostics = {
      dewarpFailed: false,
      splitFailed: false,
      fingerOverText: false,
      possibleDuplicate: false,
      passthrough: false,
      width: 1000,
      height: 1400,
      ...custom,
    }
    const flags = resolvePageFlags(page, source, diagnostics)
    return { diagnostics, flags }
  }

  const thumbnailDraftPage = vi.fn(async (_h: HomeHost, _did: string, pageId: string) => {
    const page = current.pages.find((p) => p.id === pageId)
    const source = page ? current.sources.find((s) => s.id === page.sourceId) : undefined
    if (page && source && options?.diagnosticsForPage) {
      const { diagnostics, flags } = computeDiagnostics(page, source)
      current = {
        ...current,
        pages: current.pages.map((p) => (p.id === pageId ? { ...p, flags } : p)),
      }
      return {
        bytesBase64: btoa(`thumb-${pageId}`),
        width: 200,
        height: 280,
        diagnostics,
        flags,
      }
    }
    return {
      bytesBase64: btoa(`thumb-${pageId}`),
      width: 200,
      height: 280,
    }
  })
  const readDraftSource = vi.fn(async () => ({
    bytes: TINY_JPEG,
    mime: 'image/jpeg',
    width: 1600,
    height: 1200,
  }))
  const renderDraftPage = vi.fn(async (_h: HomeHost, _did: string, pageId: string) => {
    const page = current.pages.find((p) => p.id === pageId)
    const source = page ? current.sources.find((s) => s.id === page.sourceId) : undefined
    const { diagnostics, flags } =
      page && source
        ? computeDiagnostics(page, source)
        : {
            diagnostics: {
              dewarpFailed: false,
              splitFailed: false,
              fingerOverText: false,
              possibleDuplicate: false,
              passthrough: false,
              width: 1000,
              height: 1400,
            },
            flags: [] as ScanPageFlag[],
          }
    if (page && source && options?.diagnosticsForPage) {
      current = {
        ...current,
        pages: current.pages.map((p) => (p.id === pageId ? { ...p, flags } : p)),
      }
    }
    return {
      bytes: TINY_JPEG,
      cacheKey: `ck-${pageId}`,
      diagnostics,
      flags,
    }
  })

  const updatePageSettings = vi.fn(
    async (_h: HomeHost, _did: string, pageId: string, patch: ScanPageSettingsPatch) => {
      current = {
        ...current,
        pages: current.pages.map((p) => {
          if (p.id !== pageId) return p
          const src = current.sources.find((s) => s.id === p.sourceId)
          const defaultLook: ScanLook = src?.settings.kind === 'book' ? 'clear' : 'original'
          if (patch.reset) {
            return {
              ...p,
              settings: {
                ...p.settings,
                quad: null,
                fineRotation: 0,
                rotation90: 0 as ScanRotation90,
                look: defaultLook,
              },
            }
          }
          return {
            ...p,
            settings: {
              ...p.settings,
              ...(patch.quad !== undefined ? { quad: patch.quad } : {}),
              ...(patch.fineRotation !== undefined ? { fineRotation: patch.fineRotation } : {}),
              ...(patch.rotation90 !== undefined ? { rotation90: patch.rotation90 } : {}),
              ...(patch.look !== undefined ? { look: patch.look } : {}),
            },
          }
        }),
      }
      return current
    },
  )

  const updateSourceSettings = vi.fn(
    async (_h: HomeHost, _did: string, sourceId: string, newSettings: ScanSourceSettings) => {
      const oldSource = current.sources.find((s) => s.id === sourceId)!
      const switchedToBook = oldSource.settings.kind === 'document' && newSettings.kind === 'book'
      const defaultLook: ScanLook = newSettings.kind === 'book' ? 'clear' : 'original'
      const firstPos = current.pages.findIndex((p) => p.sourceId === sourceId)
      const oldPages = current.pages.filter((p) => p.sourceId === sourceId)
      const remaining = current.pages.filter((p) => p.sourceId !== sourceId)

      const targetParts: ScanPagePart[] =
        newSettings.layout === 'single'
          ? ['whole']
          : newSettings.order === 'right-first'
            ? ['right', 'left']
            : ['left', 'right']

      const splitChanged =
        oldSource.settings.layout !== newSettings.layout ||
        JSON.stringify(oldSource.settings.split ?? null) !==
          JSON.stringify(newSettings.split ?? null)

      const rebuilt: ScanDraftPage[] = targetParts.map((part, idx) => {
        const matched =
          oldPages.find((p) => p.part === part) ?? (idx === 0 ? oldPages[0] : undefined)
        if (matched) {
          const look: ScanLook =
            switchedToBook && matched.settings.look === 'original' ? 'clear' : matched.settings.look
          return {
            ...matched,
            part,
            settings: {
              ...matched.settings,
              part,
              quad: splitChanged ? null : matched.settings.quad,
              look,
            },
            flags: [],
          }
        }
        return makePage(`p-new-${nextPageSeq++}`, sourceId, {
          part,
          look: defaultLook,
          rotation90: 0,
          fineRotation: 0,
          flags: [],
        })
      })

      const nextPages = [...remaining]
      nextPages.splice(Math.max(0, firstPos), 0, ...rebuilt)

      const liveIds = new Set(nextPages.map((p) => p.id))
      for (const id of [...ocrCacheByPageId.keys()]) {
        if (!liveIds.has(id)) ocrCacheByPageId.delete(id)
      }

      current = {
        ...current,
        sources: current.sources.map((s) =>
          s.id === sourceId ? { ...s, settings: newSettings } : s,
        ),
        pages: nextPages,
      }
      return current
    },
  )

  const launchBookCamera = vi.fn(
    async (_h: HomeHost, opts?: BookCameraLaunchOptions): Promise<BookCameraLaunchResult> => {
      if (options?.bookLaunch) return options.bookLaunch(opts)
      return {
        draftId: opts?.draftId ?? current.id,
        capturedCount: 1,
        cancelled: false,
      }
    },
  )

  const ingestDraftIncoming = vi.fn(
    async (_h: HomeHost, draftId: string): Promise<ScanDraftIngestResult> => {
      if (options?.onIngest) {
        const res = options.onIngest(current, draftId)
        current = res.nextDraft
        return {
          draft: current,
          ingestedSources: res.ingestedSources,
          discardedIncomplete: 0,
          addedPageIds: res.addedPageIds,
        }
      }
      const newSrc = makeSource(`s-book-${nextPageSeq}`, {
        kind: 'book',
        layout: 'spread',
        finger: true,
        order: 'left-first',
      })
      const pL = makePage(`p-book-${nextPageSeq++}`, newSrc.id, { part: 'left', look: 'clear' })
      const pR = makePage(`p-book-${nextPageSeq++}`, newSrc.id, { part: 'right', look: 'clear' })
      current = {
        ...current,
        sources: [...current.sources, newSrc],
        pages: [...current.pages, pL, pR],
      }
      return {
        draft: current,
        ingestedSources: 1,
        discardedIncomplete: 0,
        addedPageIds: [pL.id, pR.id],
      }
    },
  )

  return {
    getCurrent: () => current,
    ocrCacheByPageId,
    env: {
      openDraft,
      closeDraft,
      thumbnailDraftPage,
      readDraftSource,
      renderDraftPage,
      updatePageSettings,
      updateSourceSettings,
      launchBookCamera,
      ingestDraftIncoming,
    } satisfies Partial<ScanEnv>,
    spies: {
      openDraft,
      closeDraft,
      thumbnailDraftPage,
      readDraftSource,
      renderDraftPage,
      updatePageSettings,
      updateSourceSettings,
      launchBookCamera,
      ingestDraftIncoming,
    },
  }
}

function makeFakeHost() {
  const toasts: string[] = []
  const client = {
    transport: { invoke: vi.fn(async () => ({ ok: true })), listen: async () => () => {} },
    getAppPrefs: vi.fn(async () => ({
      lang: 'ko',
      theme: 'light',
      hwpDefaultFormat: 'hwpx',
      aiEnabled: false,
      tipsSeen: [],
    })),
    setAppPrefs: vi.fn(async (p: Record<string, unknown>) => p),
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

  return { host, toasts }
}

const roots: Array<{ root: Root; container: HTMLElement }> = []

function mountFlow(host: HomeHost, env: ScanEnv, initialDraftId?: string) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <ScanEnvProvider value={env}>
          <ScanFlowScreen host={host} onClose={vi.fn()} initialDraftId={initialDraftId} />
        </ScanEnvProvider>
      </MobileLocaleProvider>,
    )
  })
  return { container }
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
})

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
})

describe('scan review screen book features', () => {
  it('switches source kind, layout, spread order, finger removal, preserves look/rotation, and cleans up shrunk pages', async () => {
    const { host } = makeFakeHost()
    const s1 = makeSource('s1', { kind: 'document', layout: 'single', finger: false })
    const s2 = makeSource('s2', { kind: 'document', layout: 'single', finger: false })
    const p1 = makePage('p1', 's1', { look: 'original', rotation90: 90, fineRotation: 2.5 })
    const p2 = makePage('p2', 's2', { look: 'original' })
    const mock = makeBookDraftEnv(makeDraft('d-book', [s1, s2], [p1, p2]))

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => ANDROID_CAP,
      },
      'd-book',
    )
    await flush()

    // Open page editor on p1 and switch to source/book settings tab
    clickEl(byTestId('scan-thumb-0'))
    await flush()
    clickEl(byTestId('scan-editor-tab-book'))
    await flush()

    // Document source hides finger removal switch and spread controls
    expect(byTestId('scan-book-finger-switch')).toBeNull()
    expect(byTestId('scan-book-open-split')).toBeNull()
    expect(byTestId('scan-book-order-group')).toBeNull()

    // 1. Switch Document -> Book: upgrades `original` to `clear`, keeps rotations, turns finger removal on
    clickEl(byTestId('scan-book-kind-book'))
    await flush()
    expect(mock.spies.updateSourceSettings).toHaveBeenCalledWith(
      host,
      'd-book',
      's1',
      expect.objectContaining({ kind: 'book', finger: true }),
    )
    expect(mock.getCurrent().pages[0]!.settings.look).toBe('clear')
    expect(mock.getCurrent().pages[0]!.settings.rotation90).toBe(90)
    expect(mock.getCurrent().pages[0]!.settings.fineRotation).toBe(2.5)
    expect(byTestId('scan-book-finger-switch')).toHaveProperty('checked', true)

    // 2. Toggle finger removal OFF
    clickEl(byTestId('scan-book-finger-switch'))
    await flush()
    expect(mock.spies.updateSourceSettings).toHaveBeenLastCalledWith(
      host,
      'd-book',
      's1',
      expect.objectContaining({ kind: 'book', finger: false }),
    )

    // 3. Switch layout Single -> Spread: 2 pages become 3, surviving keeps rotation/look, new page gets book default `clear`
    clickEl(byTestId('scan-book-layout-spread'))
    await flush()
    const afterSpread = mock.getCurrent()
    expect(afterSpread.pages).toHaveLength(3)
    expect(afterSpread.pages[0]!.id).toBe('p1')
    expect(afterSpread.pages[0]!.part).toBe('left')
    expect(afterSpread.pages[0]!.settings.rotation90).toBe(90)
    expect(afterSpread.pages[0]!.settings.fineRotation).toBe(2.5)
    expect(afterSpread.pages[0]!.settings.look).toBe('clear')
    expect(afterSpread.pages[1]!.sourceId).toBe('s1')
    expect(afterSpread.pages[1]!.part).toBe('right')
    expect(afterSpread.pages[1]!.settings.look).toBe('clear')
    expect(afterSpread.pages[1]!.settings.rotation90).toBe(0)
    expect(afterSpread.pages[2]!.id).toBe('p2')
    expect(byTestId('scan-book-open-split')).not.toBeNull()
    expect(byTestId('scan-book-order-group')).not.toBeNull()

    // 4. Switch spread order Left-first -> Right-first: swaps page order of s1
    const rightPageId = afterSpread.pages[1]!.id
    clickEl(byTestId('scan-book-order-right-first'))
    await flush()
    expect(mock.getCurrent().pages.map((p) => p.id)).toEqual([rightPageId, 'p1', 'p2'])

    // 5. Switch layout Spread -> Single while editing p1 (now index 1, which will be dropped in favor of index 0)
    clickEl(byTestId('scan-book-layout-single'))
    await flush()
    expect(mock.getCurrent().pages).toHaveLength(2)
    expect(mock.getCurrent().pages[0]!.part).toBe('whole')
    expect(mock.getCurrent().pages[1]!.id).toBe('p2')
    // Dropped page's OCR cache was pruned and page editor stays open on the surviving page
    expect(mock.ocrCacheByPageId.has('p1')).toBe(false)
    expect(byTestId('scan-page-editor')).not.toBeNull()

    // 6. Switch Book -> Document: hides finger removal switch and sends finger: false
    clickEl(byTestId('scan-book-kind-document'))
    await flush()
    expect(mock.spies.updateSourceSettings).toHaveBeenLastCalledWith(
      host,
      'd-book',
      's1',
      expect.objectContaining({ kind: 'document', finger: false }),
    )
    expect(byTestId('scan-book-finger-switch')).toBeNull()
  })

  it('preserves user-selected non-original look when switching Document -> Book and resets Book pages to clear', async () => {
    const { host } = makeFakeHost()
    const s1 = makeSource('s1', { kind: 'document', layout: 'single' })
    const p1 = makePage('p1', 's1', { look: 'gray', rotation90: 180 })
    const mock = makeBookDraftEnv(makeDraft('d-look', [s1], [p1]))

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => ANDROID_CAP,
      },
      'd-look',
    )
    await flush()

    clickEl(byTestId('scan-thumb-0'))
    await flush()
    clickEl(byTestId('scan-editor-tab-book'))
    await flush()

    clickEl(byTestId('scan-book-kind-book'))
    await flush()
    // Explicit gray look and 180 rotation stay intact
    expect(mock.getCurrent().pages[0]!.settings.look).toBe('gray')
    expect(mock.getCurrent().pages[0]!.settings.rotation90).toBe(180)

    // Resetting a book page restores default look `clear` (spec section 6.3)
    clickEl(byTestId('scan-editor-reset'))
    await flush()
    expect(mock.getCurrent().pages[0]!.settings.look).toBe('clear')
    expect(mock.getCurrent().pages[0]!.settings.rotation90).toBe(0)
  })

  it('drags and applies the split line on a two-page spread source', async () => {
    const { host } = makeFakeHost()
    const s1 = makeSource('s1', { kind: 'book', layout: 'spread', finger: true })
    const pL = makePage('pL', 's1', { part: 'left', look: 'clear' })
    const pR = makePage('pR', 's1', { part: 'right', look: 'clear' })
    const mock = makeBookDraftEnv(makeDraft('d-split', [s1], [pL, pR]))

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => ANDROID_CAP,
      },
      'd-split',
    )
    await flush()

    clickEl(byTestId('scan-thumb-0'))
    await flush()
    clickEl(byTestId('scan-editor-tab-book'))
    await flush()
    clickEl(byTestId('scan-book-open-split'))
    await flush()

    expect(mock.spies.readDraftSource).toHaveBeenCalledWith(host, 'd-split', 's1')
    expect(byTestId('scan-split-overlay')).not.toBeNull()

    const topHandle = byTestId('scan-split-handle-top')
    const bottomHandle = byTestId('scan-split-handle-bottom')
    const centerHandle = byTestId('scan-split-handle-center')
    expect(topHandle).not.toBeNull()
    expect(bottomHandle).not.toBeNull()
    expect(centerHandle).not.toBeNull()

    // Keyboard nudge: top right +0.05 (0.55), bottom left -0.05 (0.45), then center right +0.05 (0.60 / 0.50)
    act(() => {
      topHandle!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }),
      )
      bottomHandle!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }),
      )
      centerHandle!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }),
      )
    })
    await flush()

    clickEl(byTestId('scan-split-apply'))
    await flush()

    expect(mock.spies.updateSourceSettings).toHaveBeenCalledWith(
      host,
      'd-split',
      's1',
      expect.objectContaining({
        split: { topX: 0.6, bottomX: 0.5 },
      }),
    )
    expect(byTestId('scan-split-overlay')).toBeNull()
  })

  it('clamps split line coordinates strictly inside (0, 1)', () => {
    expect(clampSplitLine({ topX: -0.5, bottomX: 1.5 })).toEqual({ topX: 0.1, bottomX: 0.9 })
    expect(clampSplitLine({ topX: Number.NaN, bottomX: 0.42 })).toEqual({
      topX: 0.5,
      bottomX: 0.42,
    })
  })

  it('shows all 4 real engine diagnostic flags with one-line explanations and recomputes flags after editing', async () => {
    const { host } = makeFakeHost()
    const s1 = makeSource('s1', { kind: 'book', layout: 'spread', finger: true })
    const p1 = makePage('p1', 's1', {
      part: 'left',
      look: 'clear',
      flags: ['possibleDuplicate'],
    })
    const p2 = makePage('p2', 's1', { part: 'right', look: 'clear', flags: [] })

    const mock = makeBookDraftEnv(makeDraft('d-diag', [s1], [p1, p2]), {
      diagnosticsForPage: (page, source) => {
        if (page.id === 'p1') {
          return {
            dewarpFailed: source.settings.kind === 'book',
            splitFailed: source.settings.split == null,
            fingerOverText: source.settings.kind === 'book' && source.settings.finger,
          }
        }
        return {}
      },
    })

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => ANDROID_CAP,
      },
      'd-diag',
    )
    await flush(40)

    const badge0 = byTestId('scan-page-flag-0')
    expect(badge0).not.toBeNull()
    expect(badge0?.getAttribute('data-flags')).toBe(
      'dewarpFailed,splitFailed,fingerOverText,possibleDuplicate',
    )
    expect(byTestId('scan-page-flag-1')).toBeNull()
    // Review screen hydrates flags from thumbnail/draft without triggering a second compact render pass.
    expect(mock.spies.renderDraftPage).not.toHaveBeenCalled()

    // Tap badge -> one-line explanation covers all 4 flags
    clickEl(badge0)
    await flush()
    const explain = byTestId('scan-flag-explanation')?.textContent ?? ''
    expect(explain).toContain('펴지 못함')
    expect(explain).toContain('나누지 못함')
    expect(explain).toContain('손가락이 글자를 덮음')
    expect(explain).toContain('앞 쪽과 같을 수 있음')

    // Open editor and turn off finger removal -> fingerOverText disappears on recompute
    clickEl(byTestId('scan-thumb-0'))
    await flush()
    clickEl(byTestId('scan-editor-tab-book'))
    await flush()
    clickEl(byTestId('scan-book-finger-switch'))
    await flush(40)

    const editorExplain = byTestId('scan-editor-flag-explanation')?.textContent ?? ''
    expect(editorExplain).toContain('펴지 못함')
    expect(editorExplain).not.toContain('손가락이 글자를 덮음')
  })

  it('resolves page flags cleanly from persisted flags, source diagnostics, and live render diagnostics', () => {
    const basePage = makePage('p1', 's1', { flags: ['dewarpFailed', 'possibleDuplicate'] })
    const src = makeSource('s1', { kind: 'book' })

    // Before live render: uses persisted flags
    expect(resolvePageFlags(basePage, src, null)).toEqual(['dewarpFailed', 'possibleDuplicate'])

    // Live render overrides stale engine-computed flags while preserving possibleDuplicate
    expect(
      resolvePageFlags(basePage, src, {
        dewarpFailed: false,
        splitFailed: false,
        fingerOverText: true,
        possibleDuplicate: false,
        passthrough: false,
        width: 1000,
        height: 1400,
      }),
    ).toEqual(['fingerOverText', 'possibleDuplicate'])

    // Damaged pages suppress diagnostic flags
    expect(
      resolvePageFlags(makePage('p2', 's1', { damaged: true, flags: ['dewarpFailed'] }), src, null),
    ).toEqual([])
  })

  it('shows [Continue scanning - Book] based on bookAvailability and appends captured book pages via openBookCamera', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_DECLINED_TIP_ID] }, host.client)
    const s1 = makeSource('s1', { kind: 'document', layout: 'single' })
    const p1 = makePage('p1', 's1')
    const mock = makeBookDraftEnv(makeDraft('d-cont', [s1], [p1]))

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => ANDROID_CAP,
      },
      'd-cont',
    )
    await flush()

    // Even when Android user declined ML Kit notice, [Continue scanning - Book] is visible (spec 4.1)
    const bookBtn = byTestId('scan-add-book')
    expect(bookBtn).not.toBeNull()

    clickEl(bookBtn)
    await flush()

    expect(mock.spies.launchBookCamera).toHaveBeenCalledWith(
      host,
      expect.objectContaining({ draftId: 'd-cont' }),
    )
    expect(mock.spies.ingestDraftIncoming).toHaveBeenCalledWith(
      host,
      'd-cont',
      expect.objectContaining({ defaultName: '책 스캔 묶음' }),
    )
    // Two newly captured spread pages are appended with book default look `clear`
    expect(mock.getCurrent().pages).toHaveLength(3)
    expect(mock.getCurrent().pages[1]!.settings.look).toBe('clear')
    expect(mock.getCurrent().pages[2]!.settings.look).toBe('clear')
    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(3)
    expect(byTestId('scan-thumb-1')?.getAttribute('aria-current')).toBe('true')
  })

  it('hides [Continue scanning - Book] on iOS when bookScanIos is disabled and on devices without a camera', async () => {
    const { host } = makeFakeHost()
    const s1 = makeSource('s1')
    const p1 = makePage('p1', 's1')
    const mockIos = makeBookDraftEnv(makeDraft('d-ios', [s1], [p1]))

    mountFlow(
      host,
      {
        ...mockIos.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-ios',
    )
    await flush()
    expect(byTestId('scan-add-book')).toBeNull()

    const mockNoCam = makeBookDraftEnv(makeDraft('d-nocam', [s1], [p1]))
    mountFlow(
      host,
      {
        ...mockNoCam.env,
        checkCapability: async () => ({ ...ANDROID_CAP, hasCamera: false }),
      },
      'd-nocam',
    )
    await flush()
    expect(byTestId('scan-add-book')).toBeNull()
  })

  it('keeps existing draft untouched when book camera returns 0 shots or permission denied', async () => {
    const { host, toasts } = makeFakeHost()
    const s1 = makeSource('s1')
    const p1 = makePage('p1', 's1')
    let call = 0
    const mock = makeBookDraftEnv(makeDraft('d-zero', [s1], [p1]), {
      bookLaunch: async () => {
        call += 1
        if (call === 1) {
          return { draftId: 'd-zero', capturedCount: 0, cancelled: true }
        }
        throw new MobileCommandError({
          code: 'PERMISSION_DENIED',
          messageKey: 'mobile.scan.permissionDenied',
          detail: 'camera denied',
        })
      },
    })

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => ANDROID_CAP,
      },
      'd-zero',
    )
    await flush()

    // 1. 0 shots -> stays in review, does not ingest or change draft
    clickEl(byTestId('scan-add-book'))
    await flush()
    expect(mock.spies.ingestDraftIncoming).not.toHaveBeenCalled()
    expect(mock.getCurrent().pages).toHaveLength(1)
    expect(byTestId('scan-review-step')).not.toBeNull()

    // 2. Permission denied -> shows camera permission toast and stays in review
    clickEl(byTestId('scan-add-book'))
    await flush()
    expect(toasts.some((m) => m.includes('카메라 권한'))).toBe(true)
    expect(byTestId('scan-review-step')).not.toBeNull()
  })

  it('reusable openBookCamera supports creating a new draft and returns empty on zero captures', async () => {
    const { host } = makeFakeHost()
    const newDraft = makeDraft(
      'd-fresh',
      [makeSource('s-fresh', { kind: 'book', layout: 'single', finger: true })],
      [makePage('p-fresh', 's-fresh', { look: 'clear' })],
    )

    const captured = await openBookCamera({
      client: host.client,
      defaultName: '새 책 스캔',
      bridge: {
        launchBookCamera: async () => ({
          draftId: 'd-fresh',
          capturedCount: 1,
          cancelled: false,
        }),
        ingestIncoming: async (draftId, opts) => {
          expect(draftId).toBe('d-fresh')
          expect(opts?.defaultName).toBe('새 책 스캔')
          return {
            draft: newDraft,
            ingestedSources: 1,
            discardedIncomplete: 0,
            addedPageIds: ['p-fresh'],
          }
        },
      },
    })
    expect(captured.kind).toBe('captured')
    if (captured.kind === 'captured') {
      expect(captured.draftId).toBe('d-fresh')
      expect(captured.addedPageIds).toEqual(['p-fresh'])
    }

    const empty = await openBookCamera({
      client: host.client,
      bridge: {
        launchBookCamera: async () => ({
          draftId: 'd-empty',
          capturedCount: 0,
          cancelled: false,
        }),
        ingestIncoming: vi.fn(),
      },
    })
    expect(empty).toEqual({ kind: 'empty', draftId: 'd-empty' })
  })

  it('launches book camera from Scan Home [Book], creates a new draft, and opens review with OCR off when ML Kit was declined', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_DECLINED_TIP_ID] }, host.client)

    const bookSrc = makeSource('s-home-book', { kind: 'book', layout: 'spread', finger: true })
    const pL = makePage('p-hb-1', bookSrc.id, { part: 'left', look: 'clear' })
    const pR = makePage('p-hb-2', bookSrc.id, { part: 'right', look: 'clear' })
    const createdDraft = makeDraft('d-home-book', [bookSrc], [pL, pR])

    const launchBookCameraSpy = vi.fn(async (_h: HomeHost, opts?: BookCameraLaunchOptions) => {
      // Starting from home reserves a brand-new draft ID (no draftId passed in).
      expect(opts?.draftId).toBeUndefined()
      return { draftId: 'd-home-book', capturedCount: 1, cancelled: false }
    })
    const ingestDraftIncomingSpy = vi.fn(async (_h: HomeHost, draftId: string) => {
      expect(draftId).toBe('d-home-book')
      return {
        draft: createdDraft,
        ingestedSources: 1,
        discardedIncomplete: 0,
        addedPageIds: [pL.id, pR.id],
      }
    })
    const openDraftSpy = vi.fn(async () => ({
      lockToken: 'tok-hb',
      draft: createdDraft,
      ingestedFromIncoming: 0,
    }))

    mountFlow(host, {
      checkCapability: async () => ANDROID_CAP,
      listDrafts: async () => [],
      launchBookCamera: launchBookCameraSpy,
      ingestDraftIncoming: ingestDraftIncomingSpy,
      openDraft: openDraftSpy,
      closeDraft: async () => ({ ok: true }),
      thumbnailDraftPage: async () => ({ bytesBase64: btoa('thumb'), width: 200, height: 280 }),
      listRecentNames: async () => [],
    })
    await flush()

    expect(byTestId('scan-home-step')).not.toBeNull()
    const homeBookBtn = byTestId('scan-home-book')
    expect(homeBookBtn).not.toBeNull()

    clickEl(homeBookBtn)
    await flush()

    expect(launchBookCameraSpy).toHaveBeenCalledTimes(1)
    expect(ingestDraftIncomingSpy).toHaveBeenCalledTimes(1)
    expect(openDraftSpy).toHaveBeenCalledWith(host, 'd-home-book', expect.any(Object))
    expect(byTestId('scan-review-step')).not.toBeNull()
    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(2)
    // Spec 4.1: ML Kit declined user can still use Book mode, with OCR forced off.
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', false)
  })

  it('stays on Scan Home without creating a draft on 0 shots, and shows permission fallback on permission denied', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_NOTICE_TIP_ID] }, host.client)
    let call = 0
    const launchBookCameraSpy = vi.fn(async () => {
      call += 1
      if (call === 1) return { draftId: 'd-none', capturedCount: 0, cancelled: true }
      throw new MobileCommandError({
        code: 'PERMISSION_DENIED',
        messageKey: 'mobile.scan.permissionDenied',
        detail: 'camera denied',
      })
    })
    const ingestSpy = vi.fn()

    mountFlow(host, {
      checkCapability: async () => ANDROID_CAP,
      listDrafts: async () => [],
      launchBookCamera: launchBookCameraSpy,
      ingestDraftIncoming: ingestSpy,
      listRecentNames: async () => [],
    })
    await flush()

    // 1. 0 shots -> stays on Scan Home, never calls ingest
    clickEl(byTestId('scan-home-book'))
    await flush()
    expect(ingestSpy).not.toHaveBeenCalled()
    expect(byTestId('scan-home-step')).not.toBeNull()
    expect(byTestId('scan-review-step')).toBeNull()

    // 2. Permission denied -> shows permission-denied fallback with [Import from photos]
    clickEl(byTestId('scan-home-book'))
    await flush()
    expect(byTestId('scan-unavailable-view')?.getAttribute('data-reason')).toBe('permissionDenied')
    expect(byTestId('scan-fallback-import')).not.toBeNull()
  })

  it('distinguishes PERMISSION_DENIED import_photos / .importPhotos in openBookCamera and opens photo picker from both home and review', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_DECLINED_TIP_ID] }, host.client)

    // 1. Pure openBookCamera classification for Android (`PERMISSION_DENIED: import_photos`) and iOS (`.importPhotos`)
    const androidImport = await openBookCamera({
      client: host.client,
      bridge: {
        launchBookCamera: async () => {
          throw new MobileCommandError({
            code: 'PERMISSION_DENIED',
            messageKey: 'mobile.scan.permissionDenied',
            detail: 'PERMISSION_DENIED: import_photos',
          })
        },
        ingestIncoming: vi.fn(),
      },
    })
    expect(androidImport).toEqual({ kind: 'import-photos' })

    const iosImport = await openBookCamera({
      client: host.client,
      bridge: {
        launchBookCamera: async () => {
          throw new MobileCommandError({
            code: 'PERMISSION_DENIED',
            messageKey: 'mobile.scan.permissionDenied',
            detail: '.importPhotos',
          })
        },
        ingestIncoming: vi.fn(),
      },
    })
    expect(iosImport).toEqual({ kind: 'import-photos' })

    // 2. Scan Home [Book] -> import_photos -> opens photo picker and lands on review
    const photo = new File([TINY_JPEG], 'fallback-book.jpg', { type: 'image/jpeg' })
    const pickPhotos = vi.fn(async () => [photo])
    const photoSrc = makeSource('s-p1', { kind: 'document', layout: 'single' })
    const photoPage = makePage('p-p1', photoSrc.id)
    const photoDraft = makeDraft('d-photo-fb', [photoSrc], [photoPage])
    const addPhotoToDraft = vi.fn(async () => ({
      draft: photoDraft,
      addedSourceIds: [photoSrc.id],
      addedPageIds: [photoPage.id],
    }))

    mountFlow(host, {
      checkCapability: async () => ANDROID_CAP,
      listDrafts: async () => [],
      launchBookCamera: async () => {
        throw new MobileCommandError({
          code: 'PERMISSION_DENIED',
          messageKey: 'mobile.scan.permissionDenied',
          detail: 'PERMISSION_DENIED: import_photos',
        })
      },
      pickPhotos,
      addPhotoToDraft,
      openDraft: async () => ({
        lockToken: 'tok-pfb',
        draft: photoDraft,
        ingestedFromIncoming: 0,
      }),
      closeDraft: async () => ({ ok: true }),
      thumbnailDraftPage: async () => ({ bytesBase64: btoa('t'), width: 100, height: 140 }),
      listRecentNames: async () => [],
    })
    await flush()

    clickEl(byTestId('scan-home-book'))
    await flush()
    expect(pickPhotos).toHaveBeenCalledTimes(1)
    expect(addPhotoToDraft).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()

    // 3. Review [Continue scanning - Book] -> import_photos -> opens photo picker and appends to existing draft
    const appendedPage = makePage('p-p2', photoSrc.id)
    addPhotoToDraft.mockResolvedValueOnce({
      draft: makeDraft('d-photo-fb', [photoSrc], [photoPage, appendedPage]),
      addedSourceIds: [photoSrc.id],
      addedPageIds: [appendedPage.id],
    })
    clickEl(byTestId('scan-add-book'))
    await flush()
    expect(pickPhotos).toHaveBeenCalledTimes(2)
    expect(addPhotoToDraft).toHaveBeenCalledTimes(2)
    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(2)
  })
})
