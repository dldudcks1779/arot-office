/**
 * The PDF tools' domain: tool ids, choices and options. Pure values and types
 * with no pdf-lib, so screens and preload code can import them cheaply.
 */
/** Tools the window runs itself, each making a new file from the picked files */
export const PDF_TOOL_IDS = [
  'organize',
  'merge',
  'interleave',
  'split',
  'extract',
  'reverse',
  'nup',
  'rotate',
  'pageSize',
  'splitPages',
  'imagesToPdf',
  'docsToPdf',
  'pdfToImages',
  'convertFromPdf',
  'toText',
  'duplex',
  'overlay',
  'stripAnnots',
  'blankPages',
  'ocr',
  'compress',
  'encrypt',
  'decrypt',
  'repair',
  'piiMask',
] as const
export type PdfToolId = (typeof PDF_TOOL_IDS)[number]

/** Paper sizes "page size" offers (points, portrait), the PDF editor's list plus JIS B5 */
export const PDF_TOOL_PAPERS = ['A3', 'A4', 'A5', 'B5', 'Letter', 'Legal'] as const
export type PdfToolPaper = (typeof PDF_TOOL_PAPERS)[number]

/** Which PDFs a tool takes: readable ones, only password-protected ones (decrypt), or damaged ones too (repair) */
export type PdfToolAccept = 'pdf' | 'encrypted' | 'damaged'

/** Actual kind of one picked file */
export type PdfPickedFileKind = 'pdf' | 'image' | 'document'

/** What a tool accepts when picking or dropping files */
export type PdfToolInputKind = 'pdf' | 'image' | 'document' | 'mixed'

export type PdfCompressMode = 'lossless' | 'light' | 'medium' | 'strong' | 'target'
export type PdfImageOrientation = 'auto' | 'portrait' | 'landscape'
export type PdfImageOptimize = 'original' | 'balanced' | 'compact'
export type PdfConvertFormat = 'docx' | 'xlsx' | 'pptx' | 'hwpx' | 'md' | 'epub'

/** Pages a sheet will later hold N-up (duplex): 1 for no N-up */
export const PDF_TOOL_SHEET_PAGES = [1, 2, 4, 6, 8, 9, 16] as const

/** Kinds of annotation stripAnnots can remove (apps/pdf/src/main/annot-strip.ts) */
export const PDF_TOOL_ANNOT_KINDS = [
  'comments',
  'highlights',
  'drawings',
  'stamps',
  'links',
  'other',
] as const
export type PdfToolAnnotKind = (typeof PDF_TOOL_ANNOT_KINDS)[number]

/** The two files piiMask writes, in the order the card lists them and their names come out */
export const PII_MASK_OUTPUTS = ['pdf', 'text'] as const
export type PiiMaskOutput = (typeof PII_MASK_OUTPUTS)[number]

/** Space around a picture on its page (imagesToPdf) */
export const PDF_TOOL_MARGINS = ['none', 'small', 'large'] as const
export type PdfToolMargin = (typeof PDF_TOOL_MARGINS)[number]

/** One page entry in the visual Organize Pages plan */
export interface PdfOrganizePageSpec {
  /** picked/inserted PDF input id, or 'blank' for an inserted blank page */
  sourceId: string | 'blank'
  /** 0-based page index in sourceId (ignored when sourceId === 'blank') */
  sourcePageIndex: number
  /** clockwise extra rotation added on top of the source page's /Rotate */
  extraRotation: 0 | 90 | 180 | 270
  /** page size in pt for 'blank' pages */
  widthPt?: number
  heightPt?: number
}

export interface PdfToolOptions {
  /** split: legacy pages per output file */
  chunkSize?: number
  /** split: mode selector ('ranges' | 'fixed' | 'bookmarks' | 'maxSize') */
  splitMode?: 'ranges' | 'fixed' | 'bookmarks' | 'maxSize'
  /** split (ranges): comma-separated ranges like "1-3, 4-8" */
  splitRanges?: string
  /** split (ranges): merge all listed ranges into a single PDF */
  splitMergeRanges?: boolean
  /** split (fixed): pages per file or equal file count */
  splitFixedKind?: 'pagesPerFile' | 'fileCount'
  /** split (fixed): value for pagesPerFile or fileCount */
  splitFixedValue?: number
  /** split (bookmarks): nesting depth (1 or 2) */
  splitBookmarkLevel?: 1 | 2
  /** split (bookmarks): include pages before the first bookmark */
  splitIncludeLeading?: boolean
  /** split (maxSize): maximum byte size per output file */
  splitMaxBytes?: number
  /** split: custom output filename prefix */
  splitPrefix?: string
  /** split: output filename naming pattern */
  splitPattern?: 'numbered' | 'range' | 'bookmark'
  /** split: group multiple output files inside a new subfolder */
  splitCreateSubfolder?: boolean
  /** extract: "1-3,5" style, 1-based */
  pages?: string
  /** nup: pages per sheet (2-16), fill order and hairlines between cells */
  perSheet?: number
  direction?: 'horizontal' | 'vertical'
  separator?: boolean
  /** rotate: clockwise degrees added to every page */
  rotation?: 90 | 180 | 270
  /** pageSize: target paper */
  paper?: PdfToolPaper
  /** splitPages: pieces each page is cut into */
  perPage?: 2 | 4 | 9
  /** imagesToPdf: a paper, or 'image' for pages the size of each picture */
  imagePaper?: PdfToolPaper | 'image'
  /** imagesToPdf: space kept around each picture on a paper page */
  margin?: PdfToolMargin
  /** duplex: pages each sheet side will hold when printed N-up afterwards */
  sheetPages?: number
  /** overlay: under the page's content or over it */
  layer?: 'behind' | 'front'
  /** overlay: 1-based page of the background PDF */
  backgroundPage?: number
  /** overlay, stripAnnots, ocr, pdfToImages, convertFromPdf: "1-3,5" style pages, '' for every page */
  applyPages?: string
  /** stripAnnots: the kinds to remove */
  annotKinds?: PdfToolAnnotKind[]
  /** blankPages: "3,7" style 1-based pages to remove, all among the pages found */
  removePages?: string
  /** compress: kept for backward compatibility; when compressMode is absent, maps to compressMode */
  compressLevel?: 'light' | 'medium' | 'strong'
  /** encrypt: the password asked for on opening; decrypt: the one that opens it now */
  password?: string
  /** encrypt, in the window only (never sent): the password typed again */
  passwordConfirm?: string
  /** encrypt: refuse printing, copying and changes without `permissionPassword` */
  restrict?: boolean
  permissionPassword?: string

  // v2 additions
  compressMode?: PdfCompressMode
  targetSizeMb?: number
  grayscaleImages?: boolean
  linearize?: boolean
  stripMetadata?: boolean
  reocrExisting?: boolean
  reverseEven?: boolean
  itemRotations?: Record<string, 0 | 90 | 180 | 270>
  imageOrientation?: PdfImageOrientation
  imageOptimize?: PdfImageOptimize
  pdfToImagesMode?: 'pages' | 'embedded'
  imageFormat?: 'png' | 'jpg'
  imageDpi?: 150 | 200 | 300
  imageQuality?: 'high' | 'medium' | 'small'
  imageOutMode?: 'zip' | 'folder'
  targetFormat?: PdfConvertFormat
  epubTitle?: string
  epubAuthor?: string
  epubCover?: boolean
  epubPageBreaks?: boolean
  addBookmarks?: boolean
  unifyPaper?: 'keep' | PdfToolPaper
  /** merge: per-inputId 1-based page range string ("1-3,5"), empty = all pages */
  mergeRanges?: Record<string, string>
  docsOutputMode?: 'each' | 'merge'

  // piiMask (개인정보 가리기)
  /** detection kinds to keep after the detector has found everything */
  piiKinds?: string[]
  /** stricter matching: fewer false hits on names and addresses */
  piiStrict?: boolean
  /** the class roster: names matched as exact substrings where labels do not reach */
  piiNames?: string[]
  /** also find "3학년 2반 15번" style grade/class/number (off by default) */
  piiClassNo?: boolean
  /** the find session the make step reads; without one there is nothing to write */
  piiFindId?: string
  /** the candidates a person left checked in that session */
  piiPicked?: string[]
  /** which of the two files to write, in this order */
  piiOutputs?: PiiMaskOutput[]
}

export type PdfInputProblem =
  'encrypted' | 'unreadable' | 'too-large' | 'not-image' | 'not-encrypted' | 'unsupported-document'

export const COMPRESS_MODES = ['lossless', 'light', 'medium', 'strong', 'target'] as const
export type CompressMode = (typeof COMPRESS_MODES)[number]

export const COMPRESS_LEVELS = ['light', 'medium', 'strong'] as const
export type CompressLevel = (typeof COMPRESS_LEVELS)[number]

/** Longest side in pixels and JPEG quality each level asks for */
export const LEVEL_TARGETS: Record<CompressLevel, { longSide: number; quality: number }> = {
  light: { longSide: 3000, quality: 85 },
  medium: { longSide: 2000, quality: 75 },
  strong: { longSide: 1400, quality: 60 },
}
