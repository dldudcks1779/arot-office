import { describe, expect, it, vi } from 'vitest'
import {
  cancelDocSearch,
  clearSearchIndex,
  DOC_SEARCH_EVENT_NAME,
  getDocSearchPage,
  getSearchIndexStats,
  getSearchPresets,
  listenDocSearchEvents,
  openSearchedDoc,
  readPendingPdfBytes,
  readPendingPdfRange,
  saveSearchPresets,
  startDocSearch,
  submitPendingPdfPages,
  type DocSearchEvent,
} from '../src/search/index'
import { createMobileClient, type MobileTransport } from '../src/transport'

type InvokeFn = (command: string, args?: Record<string, unknown>) => Promise<unknown>

function makeClient(invoke: InvokeFn) {
  const spy = vi.fn(invoke)
  const listeners = new Map<string, Array<(payload: unknown) => void>>()
  const transport: MobileTransport = {
    invoke: spy as unknown as MobileTransport['invoke'],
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
  const emit = (event: string, payload: unknown) => {
    for (const handler of listeners.get(event) ?? []) handler(payload)
  }
  return { client: createMobileClient(transport), spy, emit }
}

describe('mobile-bridge/search', () => {
  it('invokes start, cancel, pagination, and open commands with expected payloads', async () => {
    const { client, spy } = makeClient(async (cmd) => {
      if (cmd === 'mobile_doc_search_start') return { jobId: 'job-1' }
      if (cmd === 'mobile_doc_search_cancel') return { ok: true }
      if (cmd === 'mobile_doc_search_page') {
        return { jobId: 'job-1', docId: 'd1', offset: 50, totalHits: 65, hits: [] }
      }
      if (cmd === 'mobile_doc_search_open_doc') {
        return {
          sessionId: 's1',
          docKey: 'k1',
          name: 'contract.hwp',
          ext: 'hwp',
          format: 'hwp',
          writable: true,
          ephemeral: false,
          sizeBytes: 1200,
        }
      }
      return undefined
    })

    const started = await startDocSearch(client, {
      scope: { kind: 'allFolders' },
      terms: ['계약', '위약금'],
      options: { mode: 'or', ignoreWhitespace: true },
    })
    expect(started.jobId).toBe('job-1')
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_start', {
      request: {
        scope: { kind: 'allFolders' },
        terms: ['계약', '위약금'],
        options: { mode: 'or', ignoreWhitespace: true },
      },
    })

    await cancelDocSearch(client, 'job-1')
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_cancel', { jobId: 'job-1' })

    const page = await getDocSearchPage(client, 'job-1', 'd1', 50, 100)
    expect(page.totalHits).toBe(65)
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_page', {
      jobId: 'job-1',
      docId: 'd1',
      offset: 50,
      limit: 100,
    })

    const session = await openSearchedDoc(client, 'job-1', 'd1')
    expect(session.name).toBe('contract.hwp')
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_open_doc', {
      jobId: 'job-1',
      docId: 'd1',
    })
  })

  it('normalizes raw binary responses for full and ranged PDF reads', async () => {
    const rawBuffer = new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer
    const { client, spy } = makeClient(async (cmd) => {
      if (cmd === 'mobile_doc_search_read_pdf') return rawBuffer
      if (cmd === 'mobile_doc_search_read_pdf_range') return [65, 66, 67]
      if (cmd === 'mobile_doc_search_submit_pdf_pages') return { ok: true }
      return undefined
    })

    const full = await readPendingPdfBytes(client, 'job-1', 'pdf-1')
    expect(Array.from(full)).toEqual([0x25, 0x50, 0x44, 0x46])
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_read_pdf', {
      jobId: 'job-1',
      docId: 'pdf-1',
    })

    const chunk = await readPendingPdfRange(client, 'job-1', 'pdf-1', 128, 3)
    expect(Array.from(chunk)).toEqual([65, 66, 67])
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_read_pdf_range', {
      jobId: 'job-1',
      docId: 'pdf-1',
      offset: 128,
      length: 3,
    })

    await submitPendingPdfPages(client, {
      jobId: 'job-1',
      docId: 'pdf-1',
      status: 'ok',
      pages: [{ page: 1, text: 'hello', hasTextLayer: true }],
    })
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_submit_pdf_pages', {
      payload: {
        jobId: 'job-1',
        docId: 'pdf-1',
        status: 'ok',
        pages: [{ page: 1, text: 'hello', hasTextLayer: true }],
      },
    })
  })

  it('manages presets, index stats/clear, and streams search events', async () => {
    const { client, spy, emit } = makeClient(async (cmd) => {
      if (cmd === 'mobile_doc_search_get_presets') return []
      if (cmd === 'mobile_doc_search_save_presets') {
        return [
          {
            id: 'p1',
            name: '법무',
            terms: ['위약금'],
            mode: 'or',
            ignoreWhitespace: false,
            wholeWord: false,
            createdAt: 1,
          },
        ]
      }
      if (cmd === 'mobile_doc_search_index_stats') {
        return { docCount: 12, bytes: 65536 }
      }
      if (cmd === 'mobile_doc_search_clear_index') {
        return { freedBytes: 65536 }
      }
      return undefined
    })

    expect(await getSearchPresets(client)).toEqual([])
    const saved = await saveSearchPresets(client, [
      {
        id: 'p1',
        name: '법무',
        terms: ['위약금'],
        mode: 'or',
        ignoreWhitespace: false,
        wholeWord: false,
        createdAt: 1,
      },
    ])
    expect(saved).toHaveLength(1)

    const stats = await getSearchIndexStats(client)
    expect(stats).toEqual({ docCount: 12, bytes: 65536 })
    const cleared = await clearSearchIndex(client)
    expect(cleared).toEqual({ freedBytes: 65536 })
    expect(spy).toHaveBeenCalledWith('mobile_doc_search_clear_index', undefined)

    const received: DocSearchEvent[] = []
    const unsub = await listenDocSearchEvents(client, (ev) => received.push(ev))
    emit(DOC_SEARCH_EVENT_NAME, {
      type: 'progress',
      progress: {
        jobId: 'job-1',
        phase: 'searching',
        scannedFiles: 2,
        totalFiles: 10,
        matchedDocs: 1,
        totalHits: 3,
        skippedCount: 0,
        elapsedMs: 12,
      },
    })
    expect(received).toHaveLength(1)
    expect(received[0]?.type).toBe('progress')
    unsub()
  })
})
