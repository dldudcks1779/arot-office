// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DOC_SEARCH_EVENT_NAME,
  type DocSearchEvent,
  type DocumentJumpTarget,
} from '@genoffice/mobile-bridge/search'
import {
  createMobileClient,
  type MobileDocSession,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { DocSearchScreen } from '../src/renderer/search/DocSearchScreen'
import {
  closeDocSearch,
  openDocSearch,
  resetDocSearchStoreForTest,
  setDocSearchInputDraft,
  setDocSearchOptions,
} from '../src/renderer/search/searchStore'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  if (root) {
    act(() => root?.unmount())
    root = null
  }
  if (container) {
    container.remove()
    container = null
  }
  act(() => {
    closeDocSearch()
    resetDocSearchStoreForTest()
  })
})

function makeMockHost() {
  const listeners = new Map<string, Array<(payload: unknown) => void>>()
  const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === 'mobile_doc_search_get_presets') return []
    if (cmd === 'mobile_home_list_folders') return []
    if (cmd === 'mobile_home_device_docs_access') return { supported: false, granted: false }
    if (cmd === 'mobile_doc_search_start') return { jobId: 'job-test-1' }
    if (cmd === 'mobile_doc_search_cancel') return { ok: true }
    if (cmd === 'mobile_doc_search_open_doc') {
      const docId = String(args?.docId ?? '')
      return {
        sessionId: `sess-${docId}`,
        docKey: `key-${docId}`,
        name: docId === 'd-skip' ? 'scan.pdf' : 'contract.hwp',
        ext: docId === 'd-skip' ? 'pdf' : 'hwp',
        format: docId === 'd-skip' ? 'pdf' : 'hwp',
        writable: true,
        ephemeral: false,
      } satisfies MobileDocSession
    }
    if (cmd === 'mobile_doc_search_page') {
      return {
        jobId: 'job-test-1',
        docId: 'd1',
        offset: 1,
        totalHits: 2,
        hits: [
          {
            hitId: 'h2',
            docId: 'd1',
            sentence: '보증금 반환 기한은 30일입니다.',
            highlights: [{ start: 0, end: 3, termIndex: 1 }],
            locationLabel: '문단 2',
            location: { kind: 'hwp', section: 0, para: 1, query: '보증금', offset: 0, length: 3 },
          },
        ],
      }
    }
    return undefined
  })
  const transport: MobileTransport = {
    invoke: invoke as unknown as MobileTransport['invoke'],
    listen: async (event, handler) => {
      const fn = handler as (payload: unknown) => void
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => {
        const cur = listeners.get(event)
        if (!cur) return
        const idx = cur.indexOf(fn)
        if (idx >= 0) cur.splice(idx, 1)
      }
    },
  }
  const emit = (ev: DocSearchEvent) => {
    for (const h of listeners.get(DOC_SEARCH_EVENT_NAME) ?? []) h(ev)
  }
  const opened: Array<{ name: string; loc?: DocumentJumpTarget }> = []
  const host: HomeHost = {
    client: createMobileClient(transport),
    openSession: vi.fn(async (session: MobileDocSession, opts) => {
      opened.push({ name: session.name, loc: opts?.initialLocation })
    }),
    createNew: vi.fn(async () => {}),
    openSettings: vi.fn(),
    showToast: vi.fn(),
    refreshHome: vi.fn(async () => {}),
  }
  return { host, invoke, emit, opened }
}

describe('DocSearchScreen', () => {
  it('streams matches, paginates hits, opens skipped sheet, and preserves state on remount', async () => {
    const { host, invoke, emit, opened } = makeMockHost()

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    act(() => {
      openDocSearch({ kind: 'allFolders' })
      setDocSearchInputDraft('계약 보증금 -초안')
      setDocSearchOptions({ ignoreWhitespace: true })
    })

    await act(async () => {
      root!.render(
        <MobileLocaleProvider lang="ko">
          <DocSearchScreen host={host} />
        </MobileLocaleProvider>,
      )
      await Promise.resolve()
    })

    const runBtn = container.querySelector<HTMLButtonElement>('[data-testid="doc-search-run"]')
    expect(runBtn).not.toBeNull()
    await act(async () => {
      runBtn!.click()
      await Promise.resolve()
    })

    expect(invoke).toHaveBeenCalledWith(
      'mobile_doc_search_start',
      expect.objectContaining({
        request: expect.objectContaining({
          terms: ['계약', '보증금'],
          options: expect.objectContaining({
            mode: 'or',
            ignoreWhitespace: true,
            excludeTerms: ['초안'],
          }),
        }),
      }),
    )

    // Stream doc result (1 inline hit out of hitCount=2) and 1 skipped scanned PDF
    await act(async () => {
      emit({
        type: 'docResult',
        jobId: 'job-test-1',
        doc: {
          docId: 'd1',
          name: 'contract.hwp',
          relativePath: '법무/contract.hwp',
          folderName: '계약서',
          format: 'hwp',
          sizeBytes: 2048,
          modifiedAt: 1000,
          hitCount: 2,
          hits: [
            {
              hitId: 'h1',
              docId: 'd1',
              sentence: '제3조 계약 해지 시 위약금이 발생합니다.',
              highlights: [{ start: 4, end: 6, termIndex: 0 }],
              locationLabel: '문단 1',
              location: { kind: 'hwp', section: 0, para: 0, query: '계약', offset: 4, length: 2 },
            },
          ],
        },
      })
      emit({
        type: 'skipped',
        jobId: 'job-test-1',
        skipped: {
          docId: 'd-skip',
          name: 'scan.pdf',
          relativePath: '스캔/scan.pdf',
          folderName: '계약서',
          format: 'pdf',
          reason: 'scanned_pdf',
          canOpen: true,
        },
      })
      emit({
        type: 'finished',
        progress: {
          jobId: 'job-test-1',
          phase: 'done',
          scannedFiles: 2,
          totalFiles: 2,
          matchedDocs: 1,
          totalHits: 2,
          skippedCount: 1,
          elapsedMs: 42,
        },
      })
    })

    expect(container.textContent).toContain('contract.hwp')
    expect(container.textContent).toContain('제3조 계약 해지 시 위약금이 발생합니다.')

    // Load more hits pagination
    const moreBtn = container.querySelector<HTMLButtonElement>('[data-testid="doc-search-more-d1"]')
    expect(moreBtn).not.toBeNull()
    await act(async () => {
      moreBtn!.click()
      await Promise.resolve()
    })
    expect(invoke).toHaveBeenCalledWith('mobile_doc_search_page', {
      jobId: 'job-test-1',
      docId: 'd1',
      offset: 1,
      limit: 50,
    })
    expect(container.textContent).toContain('보증금 반환 기한은 30일입니다.')

    // Tap first sentence hit -> opens document with exact jump target
    const firstHit = container.querySelector<HTMLButtonElement>('[data-testid="doc-search-hit-h1"]')
    expect(firstHit).not.toBeNull()
    await act(async () => {
      firstHit!.click()
      await Promise.resolve()
    })
    expect(opened).toHaveLength(1)
    expect(opened[0]?.name).toBe('contract.hwp')
    expect(opened[0]?.loc).toEqual({
      kind: 'hwp',
      section: 0,
      para: 0,
      query: '계약',
      offset: 4,
      length: 2,
    })

    // Open skipped-files sheet and tap [Open] on scanned PDF
    const skippedBanner = container.querySelector<HTMLButtonElement>(
      '[data-testid="doc-search-skipped-banner"]',
    )
    expect(skippedBanner).not.toBeNull()
    await act(async () => {
      skippedBanner!.click()
      await Promise.resolve()
    })
    const openSkippedBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="doc-search-skipped-open-d-skip"]',
    )
    expect(openSkippedBtn).not.toBeNull()
    await act(async () => {
      openSkippedBtn!.click()
      await Promise.resolve()
    })
    expect(opened).toHaveLength(2)
    expect(opened[1]?.name).toBe('scan.pdf')
    expect(opened[1]?.loc).toBeUndefined()

    // Unmount and remount (simulates navigating to editor and pressing Back): results stay intact
    act(() => root!.unmount())
    root = createRoot(container)
    await act(async () => {
      root!.render(
        <MobileLocaleProvider lang="ko">
          <DocSearchScreen host={host} />
        </MobileLocaleProvider>,
      )
      await Promise.resolve()
    })
    expect(container.textContent).toContain('contract.hwp')
    expect(container.textContent).toContain('보증금 반환 기한은 30일입니다.')
  })

  it('buffers search events emitted before startDocSearch resolves', async () => {
    const listeners = new Map<string, Array<(payload: unknown) => void>>()
    let resolveStart: ((v: { jobId: string }) => void) | null = null
    const transport: MobileTransport = {
      invoke: vi.fn(async (cmd: string) => {
        if (cmd === 'mobile_doc_search_get_presets') return []
        if (cmd === 'mobile_home_list_folders') return []
        if (cmd === 'mobile_home_device_docs_access') return { supported: false, granted: false }
        if (cmd === 'mobile_doc_search_start') {
          return new Promise<{ jobId: string }>((resolve) => {
            resolveStart = resolve
          })
        }
        return undefined
      }) as unknown as MobileTransport['invoke'],
      listen: async (event, handler) => {
        const fn = handler as (payload: unknown) => void
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
        return () => {}
      },
    }
    const emit = (ev: DocSearchEvent) => {
      for (const h of listeners.get(DOC_SEARCH_EVENT_NAME) ?? []) h(ev)
    }
    const host: HomeHost = {
      client: createMobileClient(transport),
      openSession: vi.fn(async () => {}),
      createNew: vi.fn(async () => {}),
      openSettings: vi.fn(),
      showToast: vi.fn(),
      refreshHome: vi.fn(async () => {}),
    }

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      openDocSearch({ kind: 'allFolders' })
      setDocSearchInputDraft('위약금')
    })
    await act(async () => {
      root!.render(
        <MobileLocaleProvider lang="ko">
          <DocSearchScreen host={host} />
        </MobileLocaleProvider>,
      )
      await Promise.resolve()
    })

    const runBtn = container.querySelector<HTMLButtonElement>('[data-testid="doc-search-run"]')!
    await act(async () => {
      runBtn.click()
      await Promise.resolve()
    })

    // Emit docResult + finished BEFORE mobile_doc_search_start resolves!
    await act(async () => {
      emit({
        type: 'docResult',
        jobId: 'job-early',
        doc: {
          docId: 'd-fast',
          name: 'fast.md',
          relativePath: 'fast.md',
          format: 'md',
          hitCount: 1,
          hits: [
            {
              hitId: 'hf1',
              docId: 'd-fast',
              sentence: '위약금 빠른 결과입니다.',
              highlights: [{ start: 0, end: 3, termIndex: 0 }],
              locationLabel: '줄 1',
              location: {
                kind: 'text',
                lineNumber: 1,
                charOffset: 0,
                charLength: 3,
                query: '위약금',
              },
            },
          ],
        },
      })
      emit({
        type: 'finished',
        progress: {
          jobId: 'job-early',
          phase: 'done',
          scannedFiles: 1,
          totalFiles: 1,
          matchedDocs: 1,
          totalHits: 1,
          skippedCount: 0,
          elapsedMs: 5,
        },
      })
      resolveStart?.({ jobId: 'job-early' })
      await Promise.resolve()
    })

    expect(container.textContent).toContain('fast.md')
    expect(container.textContent).toContain('위약금 빠른 결과입니다.')
    expect(container.querySelector('[data-testid="doc-search-stop"]')).toBeNull()
  })

  it('drops late events after cancel/finish and formats location labels in the active locale', async () => {
    const { host, emit } = makeMockHost()

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    act(() => {
      openDocSearch({ kind: 'allFolders' })
      setDocSearchInputDraft('위약금')
    })

    await act(async () => {
      root!.render(
        <MobileLocaleProvider lang="ko">
          <DocSearchScreen host={host} />
        </MobileLocaleProvider>,
      )
      await Promise.resolve()
    })

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[data-testid="doc-search-run"]')!.click()
      await Promise.resolve()
    })

    await act(async () => {
      emit({
        type: 'docResult',
        jobId: 'job-test-1',
        doc: {
          docId: 'd-deck',
          name: 'deck.pptx',
          relativePath: 'deck.pptx',
          format: 'pptx',
          hitCount: 1,
          hits: [
            {
              hitId: 'h-slide',
              docId: 'd-deck',
              sentence: '위약금 발표 노트입니다.',
              highlights: [{ start: 0, end: 3, termIndex: 0 }],
              locationLabel: 'Slide 2 (Notes)',
              location: { kind: 'pptx', slideIndex: 1, inNotes: true, query: '위약금' },
            },
          ],
        },
      })
      emit({
        type: 'finished',
        progress: {
          jobId: 'job-test-1',
          phase: 'cancelled',
          scannedFiles: 1,
          totalFiles: 5,
          matchedDocs: 1,
          totalHits: 1,
          skippedCount: 0,
          elapsedMs: 10,
        },
      })
      // Late docResult arriving AFTER cancellation must be ignored.
      emit({
        type: 'docResult',
        jobId: 'job-test-1',
        doc: {
          docId: 'd-late',
          name: 'late-ghost.docx',
          relativePath: 'late-ghost.docx',
          format: 'docx',
          hitCount: 1,
          hits: [
            {
              hitId: 'h-late',
              docId: 'd-late',
              sentence: '늦게 도착한 위약금 문장.',
              highlights: [{ start: 7, end: 10, termIndex: 0 }],
              locationLabel: '¶1',
              location: { kind: 'docx', blockIndex: 0, query: '위약금', occurrence: 0 },
            },
          ],
        },
      })
    })

    // Localized Korean label (not raw English "Slide 2 (Notes)")
    expect(container.textContent).toContain('슬라이드 2 (노트)')
    expect(container.textContent).not.toContain('Slide 2 (Notes)')
    // Late event after cancel was discarded
    expect(container.textContent).not.toContain('late-ghost.docx')
  })

  it('clicking Stop cancels synchronously without triggering form submit to restart search', async () => {
    const { host, invoke } = makeMockHost()

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    act(() => {
      openDocSearch({ kind: 'allFolders' })
      setDocSearchInputDraft('위약금')
    })

    await act(async () => {
      root!.render(
        <MobileLocaleProvider lang="ko">
          <DocSearchScreen host={host} />
        </MobileLocaleProvider>,
      )
      await Promise.resolve()
    })

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[data-testid="doc-search-run"]')!.click()
      await Promise.resolve()
    })

    const stopBtn = container.querySelector<HTMLButtonElement>('[data-testid="doc-search-stop"]')
    expect(stopBtn).not.toBeNull()

    await act(async () => {
      stopBtn!.click()
      await Promise.resolve()
    })

    const startCalls = invoke.mock.calls.filter(([cmd]) => cmd === 'mobile_doc_search_start')
    const cancelCalls = invoke.mock.calls.filter(
      ([cmd, args]) => cmd === 'mobile_doc_search_cancel' && Boolean(args?.jobId),
    )
    const staleAttachCancels = invoke.mock.calls.filter(
      ([cmd, args]) => cmd === 'mobile_doc_search_cancel' && !args?.jobId,
    )
    expect(staleAttachCancels).toHaveLength(1)
    expect(startCalls).toHaveLength(1)
    expect(cancelCalls).toHaveLength(1)
    expect(container.querySelector('[data-testid="doc-search-stop"]')).toBeNull()
    expect(container.querySelector('[data-testid="doc-search-run"]')).not.toBeNull()
  })

  it('displays dedicated localized reason for too_large skipped files', async () => {
    const { host, emit } = makeMockHost()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    act(() => {
      openDocSearch({ kind: 'allFolders' })
      setDocSearchInputDraft('위약금')
    })

    await act(async () => {
      root!.render(
        <MobileLocaleProvider lang="ko">
          <DocSearchScreen host={host} />
        </MobileLocaleProvider>,
      )
      await Promise.resolve()
    })

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[data-testid="doc-search-run"]')!.click()
      await Promise.resolve()
    })

    await act(async () => {
      emit({
        type: 'skipped',
        jobId: 'job-test-1',
        skipped: {
          docId: 'd-bomb',
          name: 'huge.xlsx',
          relativePath: 'huge.xlsx',
          format: 'xlsx',
          reason: 'too_large',
          canOpen: true,
        },
      })
    })

    await act(async () => {
      container!
        .querySelector<HTMLButtonElement>('[data-testid="doc-search-skipped-banner"]')!
        .click()
      await Promise.resolve()
    })

    expect(container.textContent).toContain('huge.xlsx')
    expect(container.textContent).toContain('파일이 너무 크거나 압축 해제가 제한됨')
  })
})
