import type { MobileDocFormat } from '../transport'

export type SearchScope =
  | {
      readonly kind: 'folder'
      readonly folderId: string
      readonly subPath?: readonly string[]
      readonly label?: string
    }
  | { readonly kind: 'allFolders' }
  | { readonly kind: 'deviceDocs' }

export type SearchQueryMode = 'or' | 'and'

export interface SearchOptions {
  readonly mode: SearchQueryMode
  readonly wholeWord: boolean
  readonly ignoreWhitespace: boolean
  readonly caseSensitive: boolean
  readonly formats?: readonly MobileDocFormat[]
  readonly excludeTerms?: readonly string[]
}

export interface StartSearchRequest {
  readonly scope: SearchScope
  readonly terms: readonly string[]
  readonly rawQuery?: string
  readonly options?: Partial<SearchOptions>
}

export interface StartSearchResponse {
  readonly jobId: string
}

export type DocumentJumpTarget =
  | {
      readonly kind: 'pdf'
      /** 1-based page number. */
      readonly page: number
      readonly query: string
      readonly charStart?: number
      readonly charEnd?: number
    }
  | {
      readonly kind: 'hwp'
      readonly section: number
      readonly para: number
      readonly path?: readonly number[]
      readonly query: string
      readonly offset?: number
      readonly length?: number
      /** 0-based occurrence index of `query` inside `section` (body + tables + textboxes). */
      readonly sectionOccurrence?: number
      /** 0-based occurrence index of `query` across the entire document. */
      readonly occurrence?: number
    }
  | {
      readonly kind: 'docx'
      readonly blockIndex: number
      readonly query: string
      readonly occurrence?: number
    }
  | {
      readonly kind: 'sheet'
      readonly sheetIndex: number
      readonly sheetName: string
      readonly row: number
      readonly col: number
      readonly query: string
    }
  | {
      readonly kind: 'pptx'
      readonly slideIndex: number
      readonly inNotes: boolean
      readonly query: string
    }
  | {
      readonly kind: 'text'
      /** 1-based line number. */
      readonly lineNumber: number
      /** 0-based UTF-16 character offset inside the document. */
      readonly charOffset: number
      readonly charLength: number
      readonly query: string
    }
  | {
      readonly kind: 'html'
      readonly blockIndex: number
      readonly query: string
      readonly occurrence?: number
    }
  | {
      readonly kind: 'epub'
      readonly spineIndex: number
      readonly charOffset: number
      readonly charLength: number
      readonly query: string
    }
  | {
      readonly kind: 'xmind'
      readonly sheetIndex: number
      readonly topicId?: string
      readonly query: string
    }

export interface HighlightRange {
  /** UTF-16 code-unit start offset within `sentence`. */
  readonly start: number
  /** UTF-16 code-unit end offset within `sentence`. */
  readonly end: number
  /** Index of the matched term in `terms`. */
  readonly termIndex: number
}

export interface SearchSentenceHit {
  readonly hitId: string
  readonly docId: string
  readonly sentence: string
  readonly highlights: readonly HighlightRange[]
  readonly locationLabel: string
  readonly location: DocumentJumpTarget
}

export interface SearchDocResult {
  readonly docId: string
  readonly name: string
  readonly relativePath: string
  readonly folderName?: string
  readonly format: MobileDocFormat
  readonly sizeBytes?: number
  readonly modifiedAt?: number
  readonly hitCount: number
  readonly hits: readonly SearchSentenceHit[]
}

export type SkipReason =
  | 'scanned_pdf'
  | 'encrypted'
  | 'distribution'
  | 'cloud_only'
  | 'too_large'
  | 'corrupt'
  | 'unsupported'
  | 'read_error'

export interface SkippedDoc {
  readonly docId: string
  readonly name: string
  readonly relativePath: string
  readonly folderName?: string
  readonly format?: MobileDocFormat
  readonly reason: SkipReason
  readonly canOpen: boolean
}

export type SearchPhase = 'walking' | 'searching' | 'done' | 'cancelled' | 'error'

export interface SearchProgress {
  readonly jobId: string
  readonly phase: SearchPhase
  readonly totalFiles: number
  readonly scannedFiles: number
  readonly matchedDocs: number
  readonly totalHits: number
  readonly skippedCount: number
  readonly currentFile?: string
  readonly elapsedMs: number
  readonly errorMessage?: string
}

export interface PendingPdfExtract {
  readonly jobId: string
  readonly docId: string
  readonly name: string
  readonly sizeBytes?: number
}

export type DocSearchEvent =
  | { readonly type: 'progress'; readonly progress: SearchProgress }
  | { readonly type: 'docResult'; readonly jobId: string; readonly doc: SearchDocResult }
  | { readonly type: 'skipped'; readonly jobId: string; readonly skipped: SkippedDoc }
  | { readonly type: 'pdfNeeded'; readonly jobId: string; readonly pdf: PendingPdfExtract }
  | { readonly type: 'finished'; readonly progress: SearchProgress }

export interface SearchPageResponse {
  readonly jobId: string
  readonly docId: string
  readonly totalHits: number
  readonly offset: number
  readonly hits: readonly SearchSentenceHit[]
}

export interface PdfExtractedPagePayload {
  /** 1-based page number. */
  readonly page: number
  readonly text: string
  readonly hasTextLayer: boolean
}

export interface SubmitPdfPagesPayload {
  readonly jobId: string
  readonly docId: string
  readonly status: 'ok' | 'scanned' | 'encrypted' | 'corrupt' | 'read_error'
  readonly pages: readonly PdfExtractedPagePayload[]
}

export interface KeywordPreset {
  readonly id: string
  readonly name: string
  readonly terms: readonly string[]
  readonly mode: SearchQueryMode
  readonly ignoreWhitespace: boolean
  readonly wholeWord: boolean
  readonly createdAt: number
}

export interface SearchIndexStats {
  readonly bytes: number
  readonly docCount: number
}
