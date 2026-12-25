// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createMobileClient, type MobileTransport } from '@genoffice/mobile-bridge/transport'
import { PdfSearchQueue } from '../src/renderer/search/pdfSearchClient'

function makeClient(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  const spy = vi.fn(invoke)
  const transport: MobileTransport = {
    invoke: spy as unknown as MobileTransport['invoke'],
    listen: async () => () => {},
  }
  return { client: createMobileClient(transport), spy }
}

describe('PdfSearchQueue', () => {
  it('cancels stale jobs cleanly without calling submit for cancelled tasks', async () => {
    const pending: Array<(buf: ArrayBuffer) => void> = []
    const { client, spy } = makeClient(async (cmd) => {
      if (cmd === 'mobile_doc_search_read_pdf') {
        return new Promise<ArrayBuffer>((resolve) => {
          pending.push(resolve)
        })
      }
      return undefined
    })

    const queue = new PdfSearchQueue(client)
    queue.enqueue({ jobId: 'job-1', docId: 'd1', name: 'a.pdf', sizeBytes: 1024 })
    queue.cancel('job-1')
    for (const resolve of pending) resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer)
    await new Promise((r) => setTimeout(r, 10))
    queue.dispose()

    expect(spy).not.toHaveBeenCalledWith('mobile_doc_search_submit_pdf_pages', expect.anything())
  })

  it('destroys PDF.js task on cancel during large range streaming so subsequent PDF search finishes', async () => {
    let rangeAnsweredOnCancel = false
    let destroyCalls = 0
    const pendingRangeResolvers: Array<(buf: ArrayBuffer) => void> = []

    class FakeRangeTransport {
      constructor(
        public readonly length: number,
        public readonly initialData: Uint8Array | null,
      ) {}
      onDataRange(_begin: number, chunk: Uint8Array): void {
        if (chunk.byteLength === 0) rangeAnsweredOnCancel = true
      }
      requestDataRange(_begin: number, _end: number): void {}
    }

    const loadPdfJs = async () => ({
      PDFDataRangeTransport: FakeRangeTransport,
      getDocument: (params: Record<string, unknown>) => {
        const transport = params.range as FakeRangeTransport
        // Trigger a range fetch that stays pending until cancel occurs.
        transport.requestDataRange(0, 262144)
        return {
          promise: new Promise<never>(() => {
            // Never resolves on its own unless destroyed/aborted.
          }),
          destroy: () => {
            destroyCalls += 1
            // Simulate PDF.js issuing a late range call after cancel; must be answered immediately.
            transport.requestDataRange(262144, 524288)
          },
        }
      },
    })

    const submitted: Array<Record<string, unknown>> = []
    const { client } = makeClient(async (cmd, args) => {
      if (cmd === 'mobile_doc_search_read_pdf_range') {
        return new Promise<ArrayBuffer>((resolve) => {
          pendingRangeResolvers.push(resolve)
        })
      }
      if (cmd === 'mobile_doc_search_read_pdf') {
        return new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer
      }
      if (cmd === 'mobile_doc_search_submit_pdf_pages') {
        submitted.push(args ?? {})
        return { ok: true }
      }
      return undefined
    })

    const fakeWorker = () => {
      const listeners = new Map<string, Set<(ev: unknown) => void>>()
      return {
        postMessage: (msg: { id: number }) => {
          setTimeout(() => {
            for (const fn of listeners.get('message') ?? []) {
              fn({
                data: {
                  id: msg.id,
                  status: 'ok',
                  pages: [{ page: 1, text: '위약금 확인', hasTextLayer: true }],
                },
              })
            }
          }, 0)
        },
        addEventListener: (type: string, fn: (ev: unknown) => void) => {
          const set = listeners.get(type) ?? new Set()
          set.add(fn)
          listeners.set(type, set)
        },
        removeEventListener: (type: string, fn: (ev: unknown) => void) => {
          listeners.get(type)?.delete(fn)
        },
        terminate: () => {},
      }
    }

    const queue = new PdfSearchQueue(client, {
      createWorker: fakeWorker as never,
      loadPdfJs: loadPdfJs as never,
    })

    // 1. Start a 40 MB PDF (triggers PDF.js range streaming path) and cancel mid-flight.
    queue.enqueue({
      jobId: 'job-large',
      docId: 'd-big',
      name: 'big.pdf',
      sizeBytes: 40 * 1024 * 1024,
    })
    await new Promise((r) => setTimeout(r, 15))
    queue.cancel('job-large')
    for (const resolve of pendingRangeResolvers) resolve(new Uint8Array(0).buffer)
    await new Promise((r) => setTimeout(r, 15))

    expect(destroyCalls).toBeGreaterThanOrEqual(1)
    expect(rangeAnsweredOnCancel).toBe(true)

    // 2. Start a brand new PDF search: queue must NOT be stuck busy and must submit cleanly.
    queue.enqueue({ jobId: 'job-next', docId: 'd-ok', name: 'small.pdf', sizeBytes: 4096 })
    await new Promise((r) => setTimeout(r, 40))
    queue.dispose()

    expect(submitted).toHaveLength(1)
    expect(submitted[0]).toMatchObject({
      payload: expect.objectContaining({
        jobId: 'job-next',
        docId: 'd-ok',
        status: 'ok',
      }),
    })
  })
})
