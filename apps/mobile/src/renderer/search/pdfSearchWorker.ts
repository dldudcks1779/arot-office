/**
 * Dedicated module worker for Android multi-document PDF text extraction using the bundled
 * PDFium WASM (`@embedpdf/pdfium`) and `@genoffice/pdf-ops` `readPdfTextWith`.
 *
 * Keeps PDFium linear memory isolated from the UI thread so large or corrupt PDFs can be
 * terminated and recycled immediately without destabilizing the WebView.
 */
import { PdfiumOpenError, readPdfTextWith } from '@genoffice/pdf-ops'
import type { PdfExtractedPagePayload } from '@genoffice/mobile-bridge/search'
import { loadBundledPdfium } from '../tools/engine/assets'
import type { EnginePdfium } from '../tools/engine/core'

export interface PdfWorkerRequest {
  readonly id: number
  readonly buffer: ArrayBuffer
}

export interface PdfWorkerResponse {
  readonly id: number
  readonly status: 'ok' | 'scanned' | 'encrypted' | 'corrupt' | 'oom'
  readonly pages: readonly PdfExtractedPagePayload[]
}

let pdfiumPromise: Promise<EnginePdfium> | null = null

function getPdfium(): Promise<EnginePdfium> {
  if (!pdfiumPromise) {
    pdfiumPromise = loadBundledPdfium().catch((err) => {
      pdfiumPromise = null
      throw err
    })
  }
  return pdfiumPromise
}

function looksLikeOom(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  return /out of memory|oom|abort|cannot enlarge memory|rangeerror|allocation/i.test(msg)
}

self.addEventListener('message', (event: MessageEvent<PdfWorkerRequest>) => {
  const { id, buffer } = event.data
  void (async () => {
    try {
      const pdfium = await getPdfium()
      const bytes = new Uint8Array(buffer)
      const doc = await readPdfTextWith(pdfium, bytes)
      const pages: PdfExtractedPagePayload[] = doc.pages.map((p) => ({
        page: p.page,
        text: p.text,
        hasTextLayer: p.hasTextLayer,
      }))
      const anyText = pages.some((p) => p.hasTextLayer && p.text.trim().length > 0)
      const resp: PdfWorkerResponse = {
        id,
        status: anyText ? 'ok' : 'scanned',
        pages,
      }
      self.postMessage(resp)
    } catch (err) {
      let status: PdfWorkerResponse['status'] = 'corrupt'
      if (err instanceof PdfiumOpenError) {
        if (err.code === 'wrong-password') {
          status = 'encrypted'
        } else {
          status = 'corrupt'
        }
      } else if (looksLikeOom(err)) {
        status = 'oom'
      }
      const resp: PdfWorkerResponse = { id, status, pages: [] }
      self.postMessage(resp)
    }
  })()
})
