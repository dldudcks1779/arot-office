import {
  invokeMobileCommand,
  type MobileClient,
  type MobileDocSession,
  type MobileUnlisten,
} from '../transport'
import type {
  DocSearchEvent,
  KeywordPreset,
  SearchIndexStats,
  SearchPageResponse,
  StartSearchRequest,
  StartSearchResponse,
  SubmitPdfPagesPayload,
} from './types'

export * from './types'

export const DOC_SEARCH_EVENT_NAME = 'mobile:doc-search-event'

function call<T>(
  client: MobileClient,
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return invokeMobileCommand<T>(client.transport, command, args)
}

export function startDocSearch(
  client: MobileClient,
  request: StartSearchRequest,
): Promise<StartSearchResponse> {
  return call(client, 'mobile_doc_search_start', { request })
}

/** Cancels a specific search job, or all active search jobs when `jobId` is omitted. */
export function cancelDocSearch(client: MobileClient, jobId?: string): Promise<{ ok: boolean }> {
  return call(client, 'mobile_doc_search_cancel', jobId ? { jobId } : {})
}

export function getDocSearchPage(
  client: MobileClient,
  jobId: string,
  docId: string,
  offset: number,
  limit: number,
): Promise<SearchPageResponse> {
  return call(client, 'mobile_doc_search_page', { jobId, docId, offset, limit })
}

export function openSearchedDoc(
  client: MobileClient,
  jobId: string,
  docId: string,
): Promise<MobileDocSession> {
  return call(client, 'mobile_doc_search_open_doc', { jobId, docId })
}

/**
 * Reads a pending PDF's raw bytes as an `ArrayBuffer` (zero base64 overhead via Tauri binary IPC)
 * for Android WebView PDFium text extraction.
 */
export async function readPendingPdfBytes(
  client: MobileClient,
  jobId: string,
  docId: string,
): Promise<Uint8Array> {
  const raw = await call<ArrayBuffer | Uint8Array | number[]>(
    client,
    'mobile_doc_search_read_pdf',
    { jobId, docId },
  )
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (Array.isArray(raw)) return new Uint8Array(raw)
  return new Uint8Array(0)
}

/**
 * Reads a byte range `[offset, offset + length)` of a pending PDF as a raw `ArrayBuffer` for
 * `PDF.js` range-streaming fallback on very large PDFs.
 */
export async function readPendingPdfRange(
  client: MobileClient,
  jobId: string,
  docId: string,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  const raw = await call<ArrayBuffer | Uint8Array | number[]>(
    client,
    'mobile_doc_search_read_pdf_range',
    { jobId, docId, offset, length },
  )
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (Array.isArray(raw)) return new Uint8Array(raw)
  return new Uint8Array(0)
}

export function submitPendingPdfPages(
  client: MobileClient,
  payload: SubmitPdfPagesPayload,
): Promise<{ ok: boolean }> {
  return call(client, 'mobile_doc_search_submit_pdf_pages', { payload })
}

export async function getSearchPresets(client: MobileClient): Promise<KeywordPreset[]> {
  const res = await call<unknown>(client, 'mobile_doc_search_get_presets')
  return Array.isArray(res) ? (res as KeywordPreset[]) : []
}

export async function saveSearchPresets(
  client: MobileClient,
  presets: readonly KeywordPreset[],
): Promise<KeywordPreset[]> {
  const res = await call<unknown>(client, 'mobile_doc_search_save_presets', {
    presets: [...presets],
  })
  return Array.isArray(res) ? (res as KeywordPreset[]) : []
}

export async function getSearchIndexStats(client: MobileClient): Promise<SearchIndexStats> {
  const res = await call<Partial<SearchIndexStats> | null | undefined>(
    client,
    'mobile_doc_search_index_stats',
  )
  return {
    bytes: typeof res?.bytes === 'number' ? res.bytes : 0,
    docCount: typeof res?.docCount === 'number' ? res.docCount : 0,
  }
}

export async function clearSearchIndex(client: MobileClient): Promise<{ freedBytes: number }> {
  const res = await call<{ freedBytes?: number } | null | undefined>(
    client,
    'mobile_doc_search_clear_index',
  )
  return { freedBytes: typeof res?.freedBytes === 'number' ? res.freedBytes : 0 }
}

export function listenDocSearchEvents(
  client: MobileClient,
  handler: (event: DocSearchEvent) => void,
): Promise<MobileUnlisten> {
  return client.transport.listen<DocSearchEvent>(DOC_SEARCH_EVENT_NAME, handler)
}
