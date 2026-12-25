import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type {
  ScanBatchPageOp,
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanDraftSource,
  ScanDraftThumbnail,
  ScanLook,
  ScanPageFlag,
  ScanPageSettingsPatch,
  ScanQuad,
  ScanRotation90,
} from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ScanEnvProvider, type ScanEnv } from '../src/renderer/tools/scan'
import ScanFlowScreen from '../src/renderer/tools/scan/ScanFlow'
import { canShowBookScanAction, ScanReviewStep } from '../src/renderer/tools/scan/ScanReviewStep'
import { clampQuadPoint, isStrictlyConvexQuad } from '../src/renderer/tools/scan/ScanCropOverlay'
import {
  resetOpenScanDraftRegistryForTest,
  ensureScanDraftSessionAdopted,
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

function makePage(
  id: string,
  sourceId: string,
  overrides?: Partial<ScanDraftPage> & {
    look?: ScanLook
    rotation90?: ScanRotation90
    fineRotation?: number
    quad?: ScanQuad | null
    flags?: readonly ScanPageFlag[]
    damaged?: boolean
  },
): ScanDraftPage {
  return {
    id,
    sourceId,
    part: overrides?.part ?? 'whole',
    settings: {
      formatVersion: 1,
      part: overrides?.part ?? 'whole',
      quad: overrides?.quad ?? null,
      fineRotation: overrides?.fineRotation ?? 0,
      rotation90: overrides?.rotation90 ?? 0,
      look: overrides?.look ?? 'original',
    },
    flags: overrides?.flags ?? [],
    damaged: overrides?.damaged ?? false,
    width: overrides?.width ?? 1000,
    height: overrides?.height ?? 1400,
  }
}

function makeSource(id: string, kind: 'document' | 'book' = 'document'): ScanDraftSource {
  return {
    id,
    file: `${id}.jpg`,
    sha256: `sha-${id}`,
    origin: kind === 'book' ? 'book-camera' : 'document-scanner',
    settings: {
      formatVersion: 1,
      kind,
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
}

function makeDraft(
  id: string,
  pages: readonly ScanDraftPage[],
  sources?: readonly ScanDraftSource[],
  overrides?: Partial<ScanDraftDetail>,
): ScanDraftDetail {
  const srcList = sources ?? pages.map((p) => makeSource(p.sourceId))
  const damagedIds = pages.filter((p) => p.damaged).map((p) => p.id)
  return {
    id,
    formatVersion: 1,
    name: overrides?.name ?? '스캔 2026-12-22 10-00',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    hidden: false,
    sources: srcList,
    pages,
    hasDamagedPages: overrides?.hasDamagedPages ?? damagedIds.length > 0,
    damagedPageIds: overrides?.damagedPageIds ?? damagedIds,
  }
}

/** Stateful in-memory draft store mock matching `draft_store.rs` semantics. */
function makeDraftEnv(initial: ScanDraftDetail) {
  let current: ScanDraftDetail = initial
  let openLock: { token: string; ownerId?: string } | null = null

  const openDraft = vi.fn(
    async (_h: HomeHost, draftId: string, opts?: { readonly ownerId?: string }) => {
      if (draftId !== current.id) {
        throw new MobileCommandError({
          code: 'INVALID_ARGUMENT',
          messageKey: 'mobile.scan.draftNotFound',
          detail: draftId,
        })
      }
      if (openLock && (!opts?.ownerId || openLock.ownerId !== opts.ownerId)) {
        throw new MobileCommandError({
          code: 'INVALID_ARGUMENT',
          messageKey: 'mobile.scan.draftAlreadyOpen',
          detail: draftId,
        })
      }
      openLock = { token: openLock?.token ?? 'tok-1', ownerId: opts?.ownerId }
      return { lockToken: openLock.token, draft: current, ingestedFromIncoming: 0 }
    },
  )

  const closeDraft = vi.fn(async (_h: HomeHost, _draftId: string) => {
    openLock = null
    return { ok: true }
  })

  const deleteDraft = vi.fn(async (_h: HomeHost, _draftId: string) => {
    openLock = null
    return { ok: true }
  })

  const renameDraft = vi.fn(async (_h: HomeHost, _draftId: string, name: string) => {
    current = { ...current, name }
    return current
  })

  const reorderPages = vi.fn(async (_h: HomeHost, _draftId: string, pageIds: readonly string[]) => {
    const byId = new Map(current.pages.map((p) => [p.id, p]))
    const nextPages = pageIds.map((id) => byId.get(id)!).filter(Boolean)
    current = { ...current, pages: nextPages }
    return current
  })

  const updatePageSettings = vi.fn(
    async (_h: HomeHost, _draftId: string, pageId: string, patch: ScanPageSettingsPatch) => {
      const pages = current.pages.map((p) => {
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
      })
      current = { ...current, pages }
      return current
    },
  )

  const batchUpdatePages = vi.fn(
    async (_h: HomeHost, _draftId: string, pageIds: readonly string[], op: ScanBatchPageOp) => {
      const target = new Set(pageIds)
      const pages = current.pages.map((p) => {
        if (!target.has(p.id)) return p
        if (op.kind === 'rotateCw90') {
          return {
            ...p,
            settings: {
              ...p.settings,
              rotation90: ((p.settings.rotation90 + 90) % 360) as ScanRotation90,
            },
          }
        }
        if (op.kind === 'rotateCcw90') {
          return {
            ...p,
            settings: {
              ...p.settings,
              rotation90: ((p.settings.rotation90 + 270) % 360) as ScanRotation90,
            },
          }
        }
        return { ...p, settings: { ...p.settings, look: op.look } }
      })
      current = { ...current, pages }
      return current
    },
  )

  const deletePages = vi.fn(async (_h: HomeHost, _draftId: string, pageIds: readonly string[]) => {
    const remove = new Set(pageIds)
    const pages = current.pages.filter((p) => !remove.has(p.id))
    const damagedIds = pages.filter((p) => p.damaged).map((p) => p.id)
    current = {
      ...current,
      pages,
      hasDamagedPages: damagedIds.length > 0,
      damagedPageIds: damagedIds,
    }
    return current
  })

  const thumbnailDraftPage = vi.fn(
    async (_h: HomeHost, _draftId: string, pageId: string): Promise<ScanDraftThumbnail> => ({
      bytesBase64: btoa(`thumb-${pageId}`),
      width: 200,
      height: 280,
    }),
  )

  const renderDraftPage = vi.fn(async () => ({
    bytes: TINY_JPEG,
    cacheKey: 'ck-1',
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

  const readDraftSource = vi.fn(async () => ({
    bytes: TINY_JPEG,
    mime: 'image/jpeg',
    width: 1000,
    height: 1400,
  }))

  return {
    getCurrent: () => current,
    env: {
      openDraft,
      closeDraft,
      deleteDraft,
      renameDraft,
      reorderPages,
      updatePageSettings,
      batchUpdatePages,
      deletePages,
      thumbnailDraftPage,
      renderDraftPage,
      readDraftSource,
    } satisfies Partial<ScanEnv>,
    spies: {
      openDraft,
      closeDraft,
      deleteDraft,
      renameDraft,
      reorderPages,
      updatePageSettings,
      batchUpdatePages,
      deletePages,
      thumbnailDraftPage,
      renderDraftPage,
      readDraftSource,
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

function mountFlow(host: HomeHost, env: ScanEnv, initialDraftId?: string, onClose = vi.fn()) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <ScanEnvProvider value={env}>
          <ScanFlowScreen host={host} onClose={onClose} initialDraftId={initialDraftId} />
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

describe('scan review screen: draft persistence, discard, and edge cases', () => {
  it('keeps draft on close without discard confirmation, and deletes draft only via [Discard draft] confirm', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-keep', [makePage('p1', 's1'), makePage('p2', 's2')])
    const mock = makeDraftEnv(draft)
    const onClose = vi.fn()

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-keep',
      onClose,
    )
    await flush()

    expect(byTestId('scan-review-step')).not.toBeNull()

    // Pressing Back closes immediately without discard confirmation and keeps draft (only closes lock).
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(byTestId('scan-discard-confirm')).toBeNull()
    expect(byTestId('scan-discard-draft-confirm')).toBeNull()
    expect(mock.spies.closeDraft).toHaveBeenCalledWith(
      host,
      'd-keep',
      expect.objectContaining({ lockToken: 'tok-1', sessionNonce: expect.any(String) }),
    )
    expect(mock.spies.deleteDraft).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)

    // Unmount first instance (as ToolsTab does when onClose fires) before reopening.
    const firstMounted = roots.pop()!
    act(() => firstMounted.root.unmount())
    firstMounted.container.remove()

    // Reopen and explicitly click [Discard draft] -> asks confirm -> deletes draft.
    const onClose2 = vi.fn()
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-keep',
      onClose2,
    )
    await flush()

    clickEl(byTestId('scan-discard-draft'))
    await flush()
    expect(byTestId('scan-discard-draft-confirm')).not.toBeNull()
    expect(mock.spies.deleteDraft).not.toHaveBeenCalled()

    const confirmBtn = byTestId('scan-discard-draft-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(confirmBtn)
    await flush()

    expect(mock.spies.deleteDraft).toHaveBeenCalledWith(host, 'd-keep')
    expect(onClose2).toHaveBeenCalledTimes(1)
  })

  it('supports drag-and-drop reordering and preserves prev/next reorder buttons', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-drag', [
      makePage('p1', 's1'),
      makePage('p2', 's2'),
      makePage('p3', 's3'),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-drag',
    )
    await flush()

    const item0 = byTestId('scan-thumb-item-0')
    const item2 = byTestId('scan-thumb-item-2')
    expect(item0).not.toBeNull()
    expect(item2).not.toBeNull()

    // Simulate HTML5 drag of item 0 onto item 2 -> order becomes [p2, p3, p1]
    act(() => {
      item0!.dispatchEvent(new Event('dragstart', { bubbles: true }))
      item2!.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }))
      item2!.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }))
      item0!.dispatchEvent(new Event('dragend', { bubbles: true }))
    })
    await flush()

    expect(mock.spies.reorderPages).toHaveBeenCalledWith(host, 'd-drag', ['p2', 'p3', 'p1'])
    expect(mock.getCurrent().pages.map((p) => p.id)).toEqual(['p2', 'p3', 'p1'])

    // Prev button moves selected page (now at index 2 = p1) earlier to index 1 -> [p2, p1, p3]
    clickEl(byTestId('scan-page-move-prev'))
    await flush()
    expect(mock.spies.reorderPages).toHaveBeenLastCalledWith(host, 'd-drag', ['p2', 'p1', 'p3'])
  })

  it('supports multi-select batch rotate, batch look, and batch delete', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-multi', [
      makePage('p1', 's1'),
      makePage('p2', 's2'),
      makePage('p3', 's3'),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-multi',
    )
    await flush()

    clickEl(byTestId('scan-multiselect-toggle'))
    await flush()
    expect(byTestId('scan-batch-toolbar')).not.toBeNull()

    // Select pages 0 and 2
    clickEl(byTestId('scan-thumb-0'))
    clickEl(byTestId('scan-thumb-2'))
    await flush()
    expect(byTestId('scan-thumb-0')?.getAttribute('aria-pressed')).toBe('true')
    expect(byTestId('scan-thumb-1')?.getAttribute('aria-pressed')).toBe('false')
    expect(byTestId('scan-thumb-2')?.getAttribute('aria-pressed')).toBe('true')

    // Batch rotate 90 CW
    clickEl(byTestId('scan-batch-rotate'))
    await flush()
    expect(mock.spies.batchUpdatePages).toHaveBeenCalledWith(host, 'd-multi', ['p1', 'p3'], {
      kind: 'rotateCw90',
    })

    // Batch set look -> gray
    clickEl(byTestId('scan-batch-look'))
    await flush()
    clickEl(byTestId('scan-batch-look-gray'))
    await flush()
    expect(mock.spies.batchUpdatePages).toHaveBeenLastCalledWith(host, 'd-multi', ['p1', 'p3'], {
      kind: 'setLook',
      look: 'gray',
    })

    // Batch delete selected pages -> only p2 remains
    clickEl(byTestId('scan-batch-delete'))
    await flush()
    expect(mock.spies.deletePages).toHaveBeenCalledWith(host, 'd-multi', ['p1', 'p3'])
    expect(mock.getCurrent().pages.map((p) => p.id)).toEqual(['p2'])
  })

  it('opens page editor for fine rotation, 90° rotation, 4 looks + apply to all, crop with loupe, and reset', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-edit', [makePage('p1', 's1'), makePage('p2', 's2')])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-edit',
    )
    await flush()

    // Tap thumbnail 0 -> opens large page editor
    clickEl(byTestId('scan-thumb-0'))
    await flush()
    expect(byTestId('scan-page-editor')).not.toBeNull()

    // Rotate 90°
    clickEl(byTestId('scan-editor-tab-rotate'))
    await flush()
    clickEl(byTestId('scan-editor-rotate-90'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(host, 'd-edit', 'p1', {
      rotation90: 90,
    })

    // Fine rotation +0.5° via Stepper
    clickEl(byTestId('scan-editor-fine-inc'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(host, 'd-edit', 'p1', {
      fineRotation: 0.5,
    })

    // Look selection: switch to 'bw' and apply to all pages
    clickEl(byTestId('scan-editor-tab-look'))
    await flush()
    clickEl(byTestId('scan-look-bw'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(host, 'd-edit', 'p1', {
      look: 'bw',
    })

    clickEl(byTestId('scan-editor-apply-look-all'))
    await flush()
    expect(mock.spies.batchUpdatePages).toHaveBeenCalledWith(host, 'd-edit', ['p1', 'p2'], {
      kind: 'setLook',
      look: 'bw',
    })

    // Re-crop mode: loads original source, drags corner showing loupe, applies quad
    clickEl(byTestId('scan-editor-tab-crop'))
    await flush()
    expect(mock.spies.readDraftSource).toHaveBeenCalledWith(host, 'd-edit', 's1')
    const tlHandle = byTestId('scan-crop-handle-topLeft')
    expect(tlHandle).not.toBeNull()

    // Keyboard nudge updates topLeft corner; pointer down shows loupe
    act(() => {
      tlHandle!.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }),
      )
    })
    await flush()
    expect(byTestId('scan-crop-loupe')).not.toBeNull()
    act(() => {
      tlHandle!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      tlHandle!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }),
      )
    })
    await flush()

    clickEl(byTestId('scan-crop-apply'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(
      host,
      'd-edit',
      'p1',
      expect.objectContaining({
        quad: expect.objectContaining({
          topLeft: expect.objectContaining({ x: 0.05, y: 0 }),
        }),
      }),
    )

    // Reset restores defaults
    clickEl(byTestId('scan-editor-reset'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenLastCalledWith(host, 'd-edit', 'p1', {
      reset: true,
    })
    expect(mock.getCurrent().pages[0]!.settings.look).toBe('original')
    expect(mock.getCurrent().pages[0]!.settings.rotation90).toBe(0)
    expect(mock.getCurrent().pages[0]!.settings.fineRotation).toBe(0)
    expect(mock.getCurrent().pages[0]!.settings.quad).toBeNull()
  })

  it('renders page flag badges from synthetic diagnostics and explains them on tap', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-flags', [
      makePage('p1', 's1', { flags: ['dewarpFailed', 'possibleDuplicate'] }),
      makePage('p2', 's2', { flags: [] }),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-flags',
    )
    await flush()

    expect(byTestId('scan-page-flag-0')).not.toBeNull()
    expect(byTestId('scan-page-flag-1')).toBeNull()
    expect(byTestId('scan-flag-explanation')).toBeNull()

    clickEl(byTestId('scan-page-flag-0'))
    await flush()
    const explanation = byTestId('scan-flag-explanation')
    expect(explanation).not.toBeNull()
    expect(explanation?.textContent).toContain('펴지 못')
    expect(explanation?.textContent).toContain('앞 쪽과 같을 수')
    // Tapping badge does NOT open page editor.
    expect(byTestId('scan-page-editor')).toBeNull()
  })

  it('shows damaged page notice, marks damaged pages, and allows deleting damaged pages', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-damaged', [
      makePage('p1', 's1'),
      makePage('p2', 's2', { damaged: true }),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-damaged',
    )
    await flush()

    expect(byTestId('scan-damaged-pages-notice')?.textContent).toContain('일부 쪽을 읽지 못했어요')
    expect(byTestId('scan-thumb-1')?.getAttribute('data-damaged')).toBe('true')

    // Tapping damaged page selects it without opening editor, and Delete removes it.
    clickEl(byTestId('scan-thumb-1'))
    await flush()
    expect(byTestId('scan-page-editor')).toBeNull()

    clickEl(byTestId('scan-page-delete'))
    await flush()
    expect(mock.spies.deletePages).toHaveBeenCalledWith(host, 'd-damaged', ['p2'])
    expect(byTestId('scan-damaged-pages-notice')).toBeNull()
  })

  it('shows unsupported format version alert without opening the draft', async () => {
    const { host } = makeFakeHost()

    mountFlow(
      host,
      {
        checkCapability: async () => IOS16_CAP,
        openDraft: async () => {
          throw new MobileCommandError({
            code: 'INVALID_ARGUMENT',
            messageKey: 'mobile.scan.draftUnsupportedVersion',
            detail: 'formatVersion 99',
          })
        },
      },
      'd-future',
    )
    await flush()

    expect(byTestId('scan-review-step')).toBeNull()
    const errView = byTestId('scan-draft-error-view')
    expect(errView).not.toBeNull()
    expect(errView?.getAttribute('data-error-kind')).toBe('unsupportedVersion')
  })

  it('focuses existing open draft and closes duplicate instance when opening an already-open draft', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-shared', [makePage('p1', 's1')])
    const mock = makeDraftEnv(draft)
    const onCloseFirst = vi.fn()
    const onCloseSecond = vi.fn()
    const onFocusExistingDraft = vi.fn()

    // First instance opens d-shared and navigates into page editor.
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-shared',
      onCloseFirst,
    )
    await flush()
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Second instance attempts to open the same draft -> receives draftAlreadyOpen -> focuses existing and closes duplicate.
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
        onFocusExistingDraft,
      },
      'd-shared',
      onCloseSecond,
    )
    await flush()

    expect(onFocusExistingDraft).toHaveBeenCalledWith('d-shared')
    expect(onCloseSecond).toHaveBeenCalledTimes(1)
    expect(onCloseFirst).not.toHaveBeenCalled()
  })

  it('controls [Continue scanning - Book] visibility from a single gate', () => {
    expect(canShowBookScanAction(ANDROID_CAP, undefined)).toBe(false)
    expect(canShowBookScanAction(ANDROID_CAP, () => {})).toBe(true)
    expect(canShowBookScanAction({ ...ANDROID_CAP, hasCamera: false }, () => {})).toBe(false)
    expect(canShowBookScanAction(IOS16_CAP, () => {})).toBe(false)
    expect(canShowBookScanAction(null, () => {})).toBe(false)

    const draft = makeDraft('d-book-slot', [makePage('p1', 's1')])
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push({ root, container })

    // Without onScanBook: button stays hidden even on Android with camera.
    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ScanReviewStep
            draft={draft}
            thumbnails={{}}
            capability={ANDROID_CAP}
            selectedIndex={0}
            ocrEnabled={true}
            ocrAllowed={true}
            ios15LatinOnly={false}
            mlKitBypassed={false}
            canScanMore={true}
            errorKey={null}
            onSelectPage={vi.fn()}
            onOpenPageEditor={vi.fn()}
            onReorderPages={vi.fn()}
            onRotatePage={vi.fn()}
            onDeletePages={vi.fn()}
            onBatchRotatePages={vi.fn()}
            onBatchSetLook={vi.fn()}
            onScanMore={vi.fn()}
            onImportPhotos={vi.fn()}
            onDiscardDraft={vi.fn()}
            onChangeOcr={vi.fn()}
            onCancel={vi.fn()}
            onCreate={vi.fn()}
          />
        </MobileLocaleProvider>,
      )
    })
    expect(byTestId('scan-add-book')).toBeNull()
  })

  it('clamps crop quad corners safely within [0, 1] and rejects degenerate zero-area quads', () => {
    const full: ScanQuad = {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 1, y: 0 },
      bottomRight: { x: 1, y: 1 },
      bottomLeft: { x: 0, y: 1 },
    }
    const clamped = clampQuadPoint(full, 'topLeft', -0.2, 0.25)
    expect(clamped.topLeft).toEqual({ x: 0, y: 0.25 })

    // Trying to move topLeft all the way onto bottomRight collapses area -> stays valid/non-degenerate
    const safe = clampQuadPoint(full, 'topLeft', 1, 1)
    expect(safe.topLeft.x).toBeLessThan(1)
  })

  it('returns to scan home with a toast and clears the lock when deleting the last page(s) deletes the draft', async () => {
    const { host, toasts } = makeFakeHost()
    const draft = makeDraft('d-last', [makePage('p1', 's1')])
    const mock = makeDraftEnv(draft)
    mock.spies.deletePages.mockImplementationOnce(async () => ({
      ...draft,
      sources: [],
      pages: [],
      hasDamagedPages: false,
      damagedPageIds: [],
      draftDeleted: true,
    }))
    const listDrafts = vi.fn(async () => [])

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
        listDrafts,
      },
      'd-last',
    )
    await flush()

    expect(byTestId('scan-review-step')).not.toBeNull()
    clickEl(byTestId('scan-page-delete'))
    await flush()

    expect(mock.spies.deletePages).toHaveBeenCalledWith(host, 'd-last', ['p1'])
    expect(byTestId('scan-review-step')).toBeNull()
    expect(byTestId('scan-home-step')).not.toBeNull()
    expect(toasts.some((m) => m.includes('지웠'))).toBe(true)
    expect(mock.spies.closeDraft).not.toHaveBeenCalled()
    expect(listDrafts).toHaveBeenCalled()
  })

  it('adopts a renderer session nonce once, forwards it to open/close, and only shows already-open toast when open in this renderer', async () => {
    const { host, toasts } = makeFakeHost()
    const draft = makeDraft('d-sess', [makePage('p1', 's1')])
    const mock = makeDraftEnv(draft)
    const adoptSession = vi.fn(async () => ({ releasedCount: 0 }))

    const { onClose } = mountFlow(
      host,
      {
        ...mock.env,
        adoptSession,
        checkCapability: async () => IOS16_CAP,
      } as ScanEnv,
      'd-sess',
    )
    await flush()

    expect(adoptSession).toHaveBeenCalledTimes(1)
    const sessionNonce = (adoptSession.mock.calls[0] as unknown as [HomeHost, string])[1]
    expect(typeof sessionNonce).toBe('string')
    expect(sessionNonce.length).toBeGreaterThan(0)
    expect(mock.spies.openDraft).toHaveBeenCalledWith(
      host,
      'd-sess',
      expect.objectContaining({ sessionNonce }),
    )

    // Closing forwards matching lockToken + sessionNonce
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mock.spies.closeDraft).toHaveBeenCalledWith(host, 'd-sess', {
      lockToken: 'tok-1',
      sessionNonce,
    })

    // Second ScanFlow in the same renderer does NOT re-call adoptSession, and if draftAlreadyOpen
    // arrives for a draft not mounted in this renderer, does NOT show the "switched to open bundle" toast.
    const first = roots.pop()!
    act(() => first.root.unmount())
    first.container.remove()

    mountFlow(
      host,
      {
        adoptSession,
        checkCapability: async () => IOS16_CAP,
        openDraft: async () => {
          throw new MobileCommandError({
            code: 'INVALID_ARGUMENT',
            messageKey: 'mobile.scan.draftAlreadyOpen',
            detail: 'd-foreign',
          })
        },
      } as ScanEnv,
      'd-foreign',
    )
    await flush()

    expect(adoptSession).toHaveBeenCalledTimes(1)
    expect(toasts.some((m) => m.includes('이미 열려 있는 묶음으로 이동'))).toBe(false)
  })

  it('fetches each page thumbnail only once even when returned flags update the draft mid-loop', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-thumb-once', [makePage('p1', 's1'), makePage('p2', 's2')])
    const mock = makeDraftEnv(draft)
    const p2Resolvers: Array<() => void> = []
    mock.spies.thumbnailDraftPage.mockImplementation(
      (_h: HomeHost, _did: string, pageId: string) => {
        if (pageId === 'p1') {
          return Promise.resolve({
            bytesBase64: btoa('thumb-p1'),
            width: 200,
            height: 280,
            flags: ['dewarpFailed'] as const,
          })
        }
        return new Promise((resolve) => {
          p2Resolvers.push(() =>
            resolve({
              bytesBase64: btoa('thumb-p2'),
              width: 200,
              height: 280,
              flags: [] as const,
            }),
          )
        })
      },
    )

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-thumb-once',
    )
    await flush(50)

    // Resolve any pending p2 request(s)
    for (const r of p2Resolvers) {
      act(() => r())
    }
    await flush(50)

    expect(mock.spies.thumbnailDraftPage).toHaveBeenCalledTimes(2)
    expect(mock.spies.thumbnailDraftPage.mock.calls.map((c) => c[2])).toEqual(['p1', 'p2'])
  })

  it('reorders thumbnails via touch/pointer events without opening the page editor', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-ptr-drag', [
      makePage('p1', 's1'),
      makePage('p2', 's2'),
      makePage('p3', 's3'),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-ptr-drag',
    )
    await flush()

    const item0 = byTestId('scan-thumb-item-0')!
    const item1 = byTestId('scan-thumb-item-1')!
    const item2 = byTestId('scan-thumb-item-2')!
    const rect = (left: number): DOMRect =>
      ({
        left,
        right: left + 96,
        top: 0,
        bottom: 140,
        width: 96,
        height: 140,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect
    vi.spyOn(item0, 'getBoundingClientRect').mockReturnValue(rect(0))
    vi.spyOn(item1, 'getBoundingClientRect').mockReturnValue(rect(108))
    vi.spyOn(item2, 'getBoundingClientRect').mockReturnValue(rect(216))

    const handle0 = byTestId('scan-thumb-drag-handle-0') ?? item0

    act(() => {
      handle0.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 7,
          pointerType: 'touch',
          clientX: 48,
          clientY: 70,
        }),
      )
      handle0.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 7,
          pointerType: 'touch',
          clientX: 250,
          clientY: 70,
        }),
      )
      handle0.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 7,
          pointerType: 'touch',
          clientX: 250,
          clientY: 70,
        }),
      )
    })
    await flush()

    expect(mock.spies.reorderPages).toHaveBeenCalledWith(host, 'd-ptr-drag', ['p2', 'p3', 'p1'])
    expect(byTestId('scan-page-editor')).toBeNull()
  })

  it('rejects concave, collinear, and bow-tie crop quads matching scan-engine validate_quad', () => {
    const rect: ScanQuad = {
      topLeft: { x: 0.1, y: 0.1 },
      topRight: { x: 0.9, y: 0.1 },
      bottomRight: { x: 0.9, y: 0.9 },
      bottomLeft: { x: 0.1, y: 0.9 },
    }

    // Concave dart (matches scan-engine engine.rs concave_dart case):
    // dragging bottomRight inward to (0.4, 0.4) creates a reflex vertex -> must stay at last valid point.
    const concaveAttempt = clampQuadPoint(rect, 'bottomRight', 0.4, 0.4)
    expect(concaveAttempt).toEqual(rect)

    // 3 collinear vertices: (0.9, 0.1), (0.5, 0.5), (0.1, 0.9) lie on one line -> must stay at last valid point.
    const collinearAttempt = clampQuadPoint(rect, 'bottomRight', 0.5, 0.5)
    expect(collinearAttempt).toEqual(rect)

    // Symmetric bow-tie attempt: dragging topRight across to (0.9, 0.9) or bottomRight to (0.9, 0.1)
    const bowtieAttempt = clampQuadPoint(rect, 'bottomRight', 0.9, 0.1)
    expect(bowtieAttempt).toEqual(rect)

    // Asymmetric bow-tie attempt from a valid quad
    const asymBase: ScanQuad = {
      topLeft: { x: 0.1, y: 0.1 },
      topRight: { x: 0.9, y: 0.8 },
      bottomRight: { x: 0.9, y: 0.95 },
      bottomLeft: { x: 0.1, y: 0.5 },
    }
    const asymBowtieAttempt = clampQuadPoint(asymBase, 'bottomRight', 0.9, 0.1)
    expect(asymBowtieAttempt).toEqual(asymBase)

    // Valid strictly convex quad update succeeds (matches engine.rs valid quad)
    const valid = clampQuadPoint(rect, 'topLeft', 0.1, 0.12)
    expect(valid.topLeft).toEqual({ x: 0.1, y: 0.12 })

    // Direct isStrictlyConvexQuad parity with packages/scan-engine/tests/engine.rs cases
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.1 },
        topRight: { x: 0.9, y: 0.9 },
        bottomRight: { x: 0.9, y: 0.1 },
        bottomLeft: { x: 0.1, y: 0.9 },
      }),
    ).toBe(false)
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.1 },
        topRight: { x: 0.9, y: 0.8 },
        bottomRight: { x: 0.9, y: 0.1 },
        bottomLeft: { x: 0.1, y: 0.5 },
      }),
    ).toBe(false)
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.1 },
        topRight: { x: 0.9, y: 0.1 },
        bottomRight: { x: 0.4, y: 0.4 },
        bottomLeft: { x: 0.1, y: 0.9 },
      }),
    ).toBe(false)
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.12 },
        topRight: { x: 0.9, y: 0.1 },
        bottomRight: { x: 0.92, y: 0.88 },
        bottomLeft: { x: 0.08, y: 0.9 },
      }),
    ).toBe(true)
  })

  it('retries ensureScanDraftSessionAdopted on the next scan open after a failure', async () => {
    resetOpenScanDraftRegistryForTest()
    const seenNonces: string[] = []
    let calls = 0
    const adoptFn = vi.fn(async (nonce: string) => {
      calls += 1
      seenNonces.push(nonce)
      if (calls === 1) {
        throw new Error('transient ipc failure')
      }
      return { releasedCount: 1 }
    })

    // First call fails transiently (swallowed for caller, but must NOT permanently cache failure).
    await expect(ensureScanDraftSessionAdopted(adoptFn)).resolves.toBeUndefined()
    expect(adoptFn).toHaveBeenCalledTimes(1)

    // Second call retries with the same renderer session nonce and succeeds.
    await expect(ensureScanDraftSessionAdopted(adoptFn)).resolves.toBeUndefined()
    expect(adoptFn).toHaveBeenCalledTimes(2)
    expect(seenNonces[1]).toBe(seenNonces[0])

    // Third call reuses the succeeded promise without calling adoptFn again.
    await expect(ensureScanDraftSessionAdopted(adoptFn)).resolves.toBeUndefined()
    expect(adoptFn).toHaveBeenCalledTimes(2)
  })

  it('keeps thumbnail badges and overlays stacked strictly below StickyActions and header bar using z-index tokens', () => {
    const mobileRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
    const tokensCss = readFileSync(
      join(mobileRoot, 'src', 'renderer', 'styles', 'm-tokens.css'),
      'utf8',
    )
    const layoutCss = readFileSync(
      join(mobileRoot, 'src', 'renderer', 'styles', 'm-layout.css'),
      'utf8',
    )
    const reviewCss = readFileSync(
      join(mobileRoot, 'src', 'renderer', 'tools', 'scan', 'scan-review.css'),
      'utf8',
    )

    const tokenNums = new Map<string, number>()
    for (const m of tokensCss.matchAll(/(--m-z-[a-z0-9-]+)\s*:\s*(\d+)\s*;/gi)) {
      tokenNums.set(m[1], Number(m[2]))
    }

    const extractProp = (css: string, selector: string, prop: string): string | null => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm')
      const m = re.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))
      if (!m) return null
      const propRe = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i')
      return propRe.exec(m[1])?.[1]?.trim() ?? null
    }

    const resolveZ = (raw: string | null): number => {
      if (!raw) return 0
      const varMatch = /^var\((--m-z-[a-z0-9-]+)\)$/i.exec(raw)
      if (!varMatch) return Number.NaN
      return tokenNums.get(varMatch[1]) ?? Number.NaN
    }

    // Thumbnail cards isolate their own stacking context so overlays cannot leak above bars.
    expect(extractProp(reviewCss, '.scan-thumb-item', 'isolation')).toBe('isolate')

    const stickyZ = resolveZ(extractProp(reviewCss, '.scan-review .ds-sticky-actions', 'z-index'))
    const headerZ = resolveZ(extractProp(layoutCss, '.mobile-appbar', 'z-index'))
    const badgeZ = resolveZ(extractProp(reviewCss, '.scan-flag-badge-btn', 'z-index'))
    const dragHandleZ = resolveZ(extractProp(reviewCss, '.scan-thumb-drag-handle', 'z-index'))
    const checkZ = resolveZ(extractProp(reviewCss, '.scan-thumb-check', 'z-index'))

    expect(stickyZ).toBeGreaterThan(0)
    expect(badgeZ).toBeGreaterThan(0)
    expect(badgeZ).toBeLessThan(stickyZ)
    expect(dragHandleZ).toBeLessThan(stickyZ)
    expect(checkZ).toBeLessThan(stickyZ)
    expect(stickyZ).toBeLessThan(headerZ)
  })
})
