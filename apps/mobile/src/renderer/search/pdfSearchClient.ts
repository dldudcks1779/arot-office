/**
 * Serialized Android PDF text extraction client for multi-document folder search.
 *
 * Uses the dedicated `pdfSearchWorker.ts` (`pdfium.wasm`) over raw binary IPC (`ArrayBuffer`,
 * zero base64) for standard PDFs, and falls back to `PDF.js` `PDFDataRangeTransport` streaming
 * 256 KB ranges via `readPendingPdfRange` when a PDF is large or causes a worker OOM.
 */
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import {
  readPendingPdfBytes,
  readPendingPdfRange,
  submitPendingPdfPages,
  type PdfExtractedPagePayload,
  type PendingPdfExtract,
  type SubmitPdfPagesPayload,
} from '@genoffice/mobile-bridge/search'
import type { PdfWorkerRequest, PdfWorkerResponse } from './pdfSearchWorker'

/** Above this size, prefer PDF.js range streaming so Android WebView does not buffer the full file. */
const RANGE_STREAM_THRESHOLD_BYTES = 32 * 1024 * 1024
const RANGE_CHUNK_SIZE = 256 * 1024

interface PdfWorkerLike {
  postMessage(message: PdfWorkerRequest, transfer: Transferable[]): void
  addEventListener(type: 'message', listener: (ev: MessageEvent<PdfWorkerResponse>) => void): void
  addEventListener(type: 'error' | 'messageerror', listener: () => void): void
  removeEventListener(
    type: 'message',
    listener: (ev: MessageEvent<PdfWorkerResponse>) => void,
  ): void
  removeEventListener(type: 'error' | 'messageerror', listener: () => void): void
  terminate(): void
}

function createDefaultWorker(): PdfWorkerLike {
  return new Worker(new URL('./pdfSearchWorker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as PdfWorkerLike
}

interface PdfJsRangeModule {
  getDocument: (params: Record<string, unknown>) => {
    promise: Promise<{
      numPages: number
      getPage: (pageNumber: number) => Promise<{
        getTextContent: () => Promise<{ items: ReadonlyArray<Record<string, unknown>> }>
        cleanup: () => void
      }>
    }>
    destroy: () => Promise<void> | void
  }
  PDFDataRangeTransport: new (
    length: number,
    initialData: Uint8Array | null,
  ) => {
    onDataRange(begin: number, chunk: Uint8Array): void
    abort?: () => void
    requestDataRange(begin: number, end: number): void
  }
}

async function loadDefaultPdfJs(): Promise<PdfJsRangeModule> {
  return (await import('../editors/pdf/view/pdfjs')) as unknown as PdfJsRangeModule
}

async function extractViaPdfJsRange(
  client: MobileClient,
  jobId: string,
  docId: string,
  sizeBytes: number,
  isCancelled: () => boolean,
  registerAbort: (fn: () => void) => void,
  loadPdfJs: () => Promise<PdfJsRangeModule>,
): Promise<Pick<SubmitPdfPagesPayload, 'status' | 'pages'>> {
  const { getDocument, PDFDataRangeTransport } = await loadPdfJs()
  if (isCancelled()) return { status: 'read_error', pages: [] }

  let aborted = false
  let resolveAbort!: () => void
  const abortPromise = new Promise<'aborted'>((resolve) => {
    resolveAbort = () => resolve('aborted')
  })

  class MobileRangeTransport extends PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number): void {
      const answerEmpty = () => {
        try {
          this.onDataRange(begin, new Uint8Array(0))
        } catch {
          // transport may already be destroyed
        }
      }
      if (aborted || isCancelled()) {
        // Always answer PDF.js range requests so its internal reader never hangs.
        answerEmpty()
        return
      }
      const length = Math.max(1, end - begin)
      void readPendingPdfRange(client, jobId, docId, begin, length)
        .then((chunk) => {
          if (aborted || isCancelled()) {
            answerEmpty()
            return
          }
          try {
            this.onDataRange(begin, chunk)
          } catch {
            // transport may already be destroyed
          }
        })
        .catch(() => {
          answerEmpty()
        })
    }
  }

  const transport = new MobileRangeTransport(sizeBytes, null)
  const task = getDocument({
    range: transport,
    rangeChunkSize: RANGE_CHUNK_SIZE,
    disableAutoFetch: true,
    disableStream: true,
  })
  const destroyTask = () => {
    try {
      transport.abort?.()
    } catch {
      // ignore
    }
    try {
      void Promise.resolve(task.destroy()).catch(() => {})
    } catch {
      // ignore
    }
  }
  registerAbort(() => {
    if (aborted) return
    aborted = true
    destroyTask()
    resolveAbort()
  })

  try {
    const raced = await Promise.race([task.promise, abortPromise])
    if (raced === 'aborted' || aborted || isCancelled()) {
      destroyTask()
      return { status: 'read_error', pages: [] }
    }
    const proxy = raced
    try {
      const pages: PdfExtractedPagePayload[] = []
      for (let p = 1; p <= proxy.numPages; p++) {
        if (aborted || isCancelled()) {
          return { status: 'read_error', pages: [] }
        }
        const pageRes = await Promise.race([proxy.getPage(p), abortPromise])
        if (pageRes === 'aborted' || aborted || isCancelled()) {
          return { status: 'read_error', pages: [] }
        }
        const page = pageRes
        try {
          const tcRes = await Promise.race([page.getTextContent(), abortPromise])
          if (tcRes === 'aborted' || aborted || isCancelled()) {
            return { status: 'read_error', pages: [] }
          }
          const parts: string[] = []
          for (const item of tcRes.items) {
            if ('str' in item && typeof item.str === 'string') {
              parts.push(item.str)
              if ('hasEOL' in item && item.hasEOL) parts.push('\n')
            }
          }
          const text = parts.join('').trim()
          pages.push({ page: p, text, hasTextLayer: text.length > 0 })
        } finally {
          try {
            page.cleanup()
          } catch {
            // ignore
          }
        }
      }
      const anyText = pages.some((p) => p.hasTextLayer)
      return { status: anyText ? 'ok' : 'scanned', pages }
    } finally {
      destroyTask()
    }
  } catch (err) {
    destroyTask()
    if (aborted || isCancelled()) {
      return { status: 'read_error', pages: [] }
    }
    const name = (err as { name?: string } | null)?.name ?? ''
    if (name === 'PasswordException') {
      return { status: 'encrypted', pages: [] }
    }
    return { status: 'corrupt', pages: [] }
  }
}

export class PdfSearchQueue {
  private worker: PdfWorkerLike | null = null
  private reqId = 0
  private queue: PendingPdfExtract[] = []
  private running = false
  private activeJobId: string | null = null
  private activeCancelToken = 0
  private activeAbort: (() => void) | null = null
  private readonly createWorker: () => PdfWorkerLike
  private readonly loadPdfJs: () => Promise<PdfJsRangeModule>

  constructor(
    private readonly client: MobileClient,
    options?: {
      createWorker?: () => PdfWorkerLike
      loadPdfJs?: () => Promise<PdfJsRangeModule>
    },
  ) {
    this.createWorker = options?.createWorker ?? createDefaultWorker
    this.loadPdfJs = options?.loadPdfJs ?? loadDefaultPdfJs
  }

  enqueue(pdf: PendingPdfExtract): void {
    if (this.activeJobId !== pdf.jobId) {
      this.resetForJob(pdf.jobId)
    }
    this.queue.push(pdf)
    if (!this.running) {
      void this.drain()
    }
  }

  cancel(jobId?: string): void {
    if (jobId && this.activeJobId && this.activeJobId !== jobId) return
    this.activeCancelToken += 1
    this.queue = []
    this.abortInFlight()
    this.recycleWorker()
  }

  dispose(): void {
    this.cancel()
    this.activeJobId = null
  }

  private abortInFlight(): void {
    const abort = this.activeAbort
    this.activeAbort = null
    if (abort) {
      try {
        abort()
      } catch {
        // ignore abort errors
      }
    }
  }

  private resetForJob(jobId: string): void {
    this.activeJobId = jobId
    this.activeCancelToken += 1
    this.queue = []
    this.abortInFlight()
    this.recycleWorker()
  }

  private recycleWorker(): void {
    if (this.worker) {
      try {
        this.worker.terminate()
      } catch {
        // ignore termination error
      }
      this.worker = null
    }
  }

  private runInWorker(buffer: ArrayBuffer, token: number): Promise<PdfWorkerResponse> {
    return new Promise((resolve) => {
      if (token !== this.activeCancelToken) {
        resolve({ id: 0, status: 'oom', pages: [] })
        return
      }
      if (!this.worker) {
        this.worker = this.createWorker()
      }
      const w = this.worker
      const id = ++this.reqId
      let settled = false
      const finish = (resp: PdfWorkerResponse) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (this.activeAbort === onAbort) {
          this.activeAbort = null
        }
        w.removeEventListener('message', onMessage)
        w.removeEventListener('error', onError)
        w.removeEventListener('messageerror', onError)
        resolve(resp)
      }
      const onAbort = () => {
        finish({ id, status: 'oom', pages: [] })
      }
      this.activeAbort = onAbort
      const timer = setTimeout(() => {
        this.recycleWorker()
        finish({ id, status: 'oom', pages: [] })
      }, 25_000)
      const onMessage = (ev: MessageEvent<PdfWorkerResponse>) => {
        if (ev.data.id !== id) return
        finish(ev.data)
      }
      const onError = () => {
        this.recycleWorker()
        finish({ id, status: 'oom', pages: [] })
      }
      w.addEventListener('message', onMessage)
      w.addEventListener('error', onError)
      w.addEventListener('messageerror', onError)
      try {
        w.postMessage({ id, buffer }, [buffer])
      } catch {
        this.recycleWorker()
        finish({ id, status: 'oom', pages: [] })
      }
    })
  }

  private async drain(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!
        const token = this.activeCancelToken
        const isCancelled = () => token !== this.activeCancelToken
        if (isCancelled()) continue

        const outcome = await this.extractOne(next, token, isCancelled)
        this.activeAbort = null
        if (isCancelled()) continue

        try {
          await submitPendingPdfPages(this.client, {
            jobId: next.jobId,
            docId: next.docId,
            status: outcome.status,
            pages: outcome.pages,
          })
        } catch {
          // Job may have been cancelled or expired on Rust side.
        }
      }
    } finally {
      this.activeAbort = null
      this.running = false
      if (this.queue.length > 0) {
        void this.drain()
      }
    }
  }

  private async extractOne(
    pdf: PendingPdfExtract,
    token: number,
    isCancelled: () => boolean,
  ): Promise<Pick<SubmitPdfPagesPayload, 'status' | 'pages'>> {
    const registerAbort = (fn: () => void) => {
      this.activeAbort = fn
    }
    // Very large PDFs stream in 256 KB ranges directly through PDF.js.
    if (typeof pdf.sizeBytes === 'number' && pdf.sizeBytes >= RANGE_STREAM_THRESHOLD_BYTES) {
      return extractViaPdfJsRange(
        this.client,
        pdf.jobId,
        pdf.docId,
        pdf.sizeBytes,
        isCancelled,
        registerAbort,
        this.loadPdfJs,
      )
    }

    let bytes: Uint8Array
    try {
      bytes = await readPendingPdfBytes(this.client, pdf.jobId, pdf.docId)
    } catch {
      return { status: 'read_error', pages: [] }
    }
    if (isCancelled()) return { status: 'read_error', pages: [] }
    if (bytes.byteLength === 0) return { status: 'corrupt', pages: [] }

    const sizeBytes = bytes.byteLength
    const transferable =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : bytes.slice().buffer

    const resp = await this.runInWorker(transferable, token)
    if (isCancelled()) return { status: 'read_error', pages: [] }

    if (resp.status === 'oom') {
      // Recycle the worker and fall back to range-streaming PDF.js.
      this.recycleWorker()
      return extractViaPdfJsRange(
        this.client,
        pdf.jobId,
        pdf.docId,
        sizeBytes,
        isCancelled,
        registerAbort,
        this.loadPdfJs,
      )
    }
    return { status: resp.status, pages: resp.pages }
  }
}
