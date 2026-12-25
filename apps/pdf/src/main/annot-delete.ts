import { chainPdfium, loadPdfium, saveDoc, withDocument } from './text-edit'
import type { Pdfium } from './text-edit'
import { drawsMeasureLabel } from './annot-write'
import type { AnnotDeleteInput, AnnotRewriteFailure } from '../shared/ipc'
import { isLockedAnnot } from '../shared/saved-annots'

/** Exports of the embedpdf build this module needs beyond the shared `Pdfium` surface */
export interface AnnotPdfium extends Pdfium {
  _FPDFAnnot_HasKey(annot: number, key: number): number
  _FPDFAnnot_GetLinkedAnnot(annot: number, key: number): number
  _FPDFAnnot_GetAP(annot: number, mode: number, buffer: number, length: number): number
  _FPDFAnnot_GetFlags(annot: number): number
}

/** Identity fields of a saved annotation (shared by deletes and in-place moves) */
export type AnnotIdentity = Pick<
  AnnotDeleteInput,
  'objNum' | 'subtype' | 'rect' | 'contents' | 'quadPoints'
>

/** pdfium FPDF_ANNOT_* subtype codes (fpdf_annot.h; same values pdf.js reports) */
const SUBTYPE_CODE: Record<AnnotDeleteInput['subtype'], number> = {
  highlight: 9,
  underline: 10,
  squiggly: 11,
  strikeout: 12,
  note: 1, // FPDF_ANNOT_TEXT (sticky-note comments)
  polygon: 7, // FPDF_ANNOT_POLYGON
  // The ink tools' targets (spec S13); matching rules are the same as above
  ink: 15, // FPDF_ANNOT_INK
  square: 5, // FPDF_ANNOT_SQUARE
  circle: 6, // FPDF_ANNOT_CIRCLE
  line: 4, // FPDF_ANNOT_LINE
  polyline: 8, // FPDF_ANNOT_POLYLINE
  freetext: 3, // FPDF_ANNOT_FREETEXT
  // What "remove margin" deletes with the margin (spec S11); same matching rules
  link: 2, // FPDF_ANNOT_LINK
  stamp: 13, // FPDF_ANNOT_STAMP
  caret: 14, // FPDF_ANNOT_CARET
  fileattachment: 17, // FPDF_ANNOT_FILEATTACHMENT
  sound: 18, // FPDF_ANNOT_SOUND
  movie: 19, // FPDF_ANNOT_MOVIE
  screen: 21, // FPDF_ANNOT_SCREEN
  printermark: 22, // FPDF_ANNOT_PRINTERMARK
  trapnet: 23, // FPDF_ANNOT_TRAPNET
  watermark: 24, // FPDF_ANNOT_WATERMARK
  '3d': 25, // FPDF_ANNOT_THREED
  richmedia: 26, // FPDF_ANNOT_RICHMEDIA
  redact: 28, // FPDF_ANNOT_REDACT
}

/** Match tolerance for the rect fallback (float32 round-trips only; rects travel unchanged) */
const RECT_TOL = 2

function annotRect(m: Pdfium, annot: number): [number, number, number, number] | null {
  // FS_RECTF: four float32 {left, top, right, bottom}
  const ptr = m._malloc(16)
  try {
    if (!m._FPDFAnnot_GetRect(annot, ptr)) return null
    const f = m.HEAPF32
    return [f[ptr >> 2]!, f[(ptr >> 2) + 1]!, f[(ptr >> 2) + 2]!, f[(ptr >> 2) + 3]!]
  } finally {
    m._free(ptr)
  }
}

const rectsClose = (
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): boolean => {
  // FS_RECTF is {left, top, right, bottom} while our rects are [x1,y1,x2,y2] with
  // y1 < y2 — compare the normalized bounds
  const norm = (r: readonly [number, number, number, number]) =>
    [
      Math.min(r[0], r[2]),
      Math.min(r[1], r[3]),
      Math.max(r[0], r[2]),
      Math.max(r[1], r[3]),
    ] as const
  const na = norm(a)
  const nb = norm(b)
  return Math.max(...na.map((v, i) => Math.abs(v - nb[i]!))) <= RECT_TOL
}

/** Run `fn` with `text` as a NUL-terminated ASCII string in the wasm heap */
function withCString<T>(m: Pdfium, text: string, fn: (ptr: number) => T): T {
  const bytes = Buffer.from(`${text}\0`, 'ascii')
  const ptr = m._malloc(bytes.length)
  m.HEAPU8.set(bytes, ptr)
  try {
    return fn(ptr)
  } finally {
    m._free(ptr)
  }
}

/** A string value of the annotation dictionary as text ('' when absent or not a string) */
function annotString(m: Pdfium, annot: number, keyName: string): string {
  return withCString(m, keyName, (key) => {
    const len = m._FPDFAnnot_GetStringValue(annot, key, 0, 0)
    if (len <= 2) return ''
    const buf = m._malloc(len)
    try {
      m._FPDFAnnot_GetStringValue(annot, key, buf, len)
      return Buffer.from(m.HEAPU8.buffer, buf, len - 2).toString('utf16le')
    } finally {
      m._free(buf)
    }
  })
}

/** /Contents of an annotation ('' when absent) */
function annotContents(m: Pdfium, annot: number): string {
  return annotString(m, annot, 'Contents')
}

/** The old annotation's text a rewrite copies unchanged (spec S13): /T and
    /CreationDate, and the comment, subject and name written on it. A key the old
    annotation does not have stays absent. */
export interface RewriteOrigin {
  authorRaw?: string
  creationDateRaw?: string
  /** /Contents, unless empty */
  contentsRaw?: string
  /** /Subj, unless empty */
  subjectRaw?: string
  /** /NM, unless empty */
  nameRaw?: string
  /** A measuring line of this app: its appearance draws /Contents as the label */
  measure?: true
}

/** The normal appearance's content stream as text ('' when there is none) */
function annotAppearance(m: AnnotPdfium, annot: number): string {
  const len = m._FPDFAnnot_GetAP(annot, 0, 0, 0)
  if (len <= 2) return ''
  const buf = m._malloc(len)
  try {
    m._FPDFAnnot_GetAP(annot, 0, buf, len)
    return Buffer.from(m.HEAPU8.buffer, buf, len - 2).toString('utf16le')
  } finally {
    m._free(buf)
  }
}

/** Read what a rewrite copies from an annotation, leaving out keys it does not have */
export function readRewriteOrigin(m: AnnotPdfium, annot: number): RewriteOrigin {
  const out: RewriteOrigin = {}
  const has = (key: string) => withCString(m, key, (ptr) => !!m._FPDFAnnot_HasKey(annot, ptr))
  if (has('T')) out.authorRaw = annotString(m, annot, 'T')
  if (has('CreationDate')) out.creationDateRaw = annotString(m, annot, 'CreationDate')
  const contents = annotContents(m, annot)
  if (contents) out.contentsRaw = contents
  const subject = annotString(m, annot, 'Subj')
  if (subject) out.subjectRaw = subject
  const name = annotString(m, annot, 'NM')
  if (name) out.nameRaw = name
  if (
    contents &&
    m._FPDFAnnot_GetSubtype(annot) === SUBTYPE_CODE.line &&
    drawsMeasureLabel(annotAppearance(m, annot), contents)
  )
    out.measure = true
  return out
}

/** Some annotation on the page has an /IRT reply link pointing at `annot`. Replies sit
    on their parent's page, so only this page is scanned. */
export function annotHasReplies(m: AnnotPdfium, page: number, annot: number): boolean {
  const target = m._EPDFAnnot_GetObjectNumber(annot)
  if (target <= 0) return false
  return withCString(m, 'IRT', (irt) => {
    const count = m._FPDFPage_GetAnnotCount(page)
    for (let i = 0; i < count; i++) {
      const other = m._FPDFPage_GetAnnot(page, i)
      if (!other) continue
      try {
        if (!m._FPDFAnnot_HasKey(other, irt)) continue
        const parent = m._FPDFAnnot_GetLinkedAnnot(other, irt)
        if (!parent) continue
        const parentNum = m._EPDFAnnot_GetObjectNumber(parent)
        m._FPDFPage_CloseAnnot(parent)
        if (parentNum === target) return true
      } finally {
        m._FPDFPage_CloseAnnot(other)
      }
    }
    return false
  })
}

/** Top-left anchors within tolerance — the only note identity that survives pdf.js
    resizing AP-less Text annot rects to its default icon size */
const cornersClose = (
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): boolean =>
  Math.abs(Math.min(a[0], a[2]) - Math.min(b[0], b[2])) <= RECT_TOL &&
  Math.abs(Math.max(a[1], a[3]) - Math.max(b[1], b[3])) <= RECT_TOL

/** All identity fields of `d` match this annotation. Contents (when given) matters:
    the comments of a note thread all share the root's rect, so rect alone would
    address the wrong thread member. */
function annotMatches(m: Pdfium, annot: number, d: AnnotIdentity): boolean {
  if (m._FPDFAnnot_GetSubtype(annot) !== SUBTYPE_CODE[d.subtype]) return false
  // the editor never asks for a locked one: this is its look-alike (a highlight painted over it)
  if (isLockedAnnot((m as AnnotPdfium)._FPDFAnnot_GetFlags(annot))) return false
  const rect = annotRect(m, annot)
  if (!rect) return false
  if (d.quadPoints?.length) {
    if (
      d.quadPoints.some((value) => !Number.isFinite(value)) ||
      d.quadPoints.length % 8 ||
      m._FPDFAnnot_CountAttachmentPoints(annot) !== d.quadPoints.length / 8
    )
      return false
    const ptr = m._malloc(32)
    try {
      for (let index = 0; index < d.quadPoints.length / 8; index++) {
        if (!m._FPDFAnnot_GetAttachmentPoints(annot, index, ptr)) return false
        for (let point = 0; point < 8; point++) {
          if (
            Math.abs(m.HEAPF32[(ptr >> 2) + point]! - d.quadPoints[index * 8 + point]!) > RECT_TOL
          )
            return false
        }
      }
    } finally {
      m._free(ptr)
    }
  } else if (d.subtype === 'note' ? !cornersClose(rect, d.rect) : !rectsClose(rect, d.rect))
    return false
  return d.contents === undefined || annotContents(m, annot) === d.contents
}

/** Object numbers of an annotation taken off its page and of its popup (0: none) */
interface RemovedNumbers {
  objNum: number
  popupNum: number
}

function removedNumbers(m: Pdfium, annot: number): RemovedNumbers {
  const objNum = Math.max(0, m._EPDFAnnot_GetObjectNumber(annot))
  const popup = withCString(m, 'Popup', (key) =>
    (m as AnnotPdfium)._FPDFAnnot_GetLinkedAnnot(annot, key),
  )
  if (!popup) return { objNum, popupNum: 0 }
  const popupNum = Math.max(0, m._EPDFAnnot_GetObjectNumber(popup))
  m._FPDFPage_CloseAnnot(popup)
  return { objNum, popupNum }
}

/** Remove by object number only when all stable identity fields still match. A full
    rewrite may reassign the number to another annotation, including one of the same subtype. */
function removeByObjNum(m: Pdfium, page: number, d: AnnotDeleteInput): RemovedNumbers | null {
  const annot = m._EPDFPage_GetAnnotByObjectNumber(page, d.objNum)
  if (!annot) return null
  const numbers = annotMatches(m, annot, d) ? removedNumbers(m, annot) : null
  m._FPDFPage_CloseAnnot(annot)
  return numbers && m._EPDFPage_RemoveAnnotByObjectNumber(page, d.objNum) ? numbers : null
}

/** Fallback: scan the page for an annotation with the same identity fields */
function removeByMatch(m: Pdfium, page: number, d: AnnotDeleteInput): RemovedNumbers | null {
  const count = m._FPDFPage_GetAnnotCount(page)
  for (let i = 0; i < count; i++) {
    const annot = m._FPDFPage_GetAnnot(page, i)
    if (!annot) continue
    const numbers = annotMatches(m, annot, d) ? removedNumbers(m, annot) : null
    m._FPDFPage_CloseAnnot(annot)
    if (numbers) return m._FPDFPage_RemoveAnnot(page, i) ? numbers : null
  }
  return null
}

/**
 * Remove saved markup annotations from the file bytes (in memory). Runs before every
 * other save stage so the object numbers still address the on-disk file; unmatched
 * entries are skipped fail-soft (same policy as image ops).
 */
export function applyAnnotDeletes(
  bytes: Uint8Array,
  deletes: AnnotDeleteInput[],
): Promise<Uint8Array> {
  return chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(m, bytes, async (doc) => {
      const pageCount = m._FPDF_GetPageCount(doc)
      const byPage = new Map<number, AnnotDeleteInput[]>()
      for (const d of deletes) {
        if (d.pageIndex < 0 || d.pageIndex >= pageCount) continue
        byPage.set(d.pageIndex, [...(byPage.get(d.pageIndex) ?? []), d])
      }
      let removed = 0
      for (const [pageIndex, list] of byPage) {
        const page = m._FPDF_LoadPage(doc, pageIndex)
        if (!page) continue
        try {
          for (const d of list) {
            if (removeByObjNum(m, page, d) || removeByMatch(m, page, d)) removed++
          }
        } finally {
          m._FPDF_ClosePage(page)
        }
      }
      return removed > 0 ? saveDoc(m, doc) : bytes
    })
  })
}

/** Find the annotation `d` addresses on a loaded page: the object number when every
    identity field still matches there, else the first annotation whose identity
    fields match. Returns an annotation handle the caller closes, or 0. */
export function findMatchingAnnot(m: Pdfium, page: number, d: AnnotIdentity): number {
  const byNum = m._EPDFPage_GetAnnotByObjectNumber(page, d.objNum)
  if (byNum) {
    if (annotMatches(m, byNum, d)) return byNum
    m._FPDFPage_CloseAnnot(byNum)
  }
  const count = m._FPDFPage_GetAnnotCount(page)
  for (let i = 0; i < count; i++) {
    const annot = m._FPDFPage_GetAnnot(page, i)
    if (!annot) continue
    if (annotMatches(m, annot, d)) return annot
    m._FPDFPage_CloseAnnot(annot)
  }
  return 0
}

/** Result of the delete stage when some deletes are the first half of a rewrite */
export interface AnnotDeletesOutcome {
  bytes: Uint8Array
  /** Rewrite keys whose deletes all succeeded: only their drawings may be written */
  succeededReplaceKeys: Set<string>
  /** Rewrite keys refused or not found; nothing of theirs was removed */
  rewriteFailures: AnnotRewriteFailure[]
  /** What each succeeded key's old annotation leaves to the new one */
  rewriteOrigins: Map<string, RewriteOrigin>
  /** Every annotation taken off its page, in the order they went */
  removed: RemovedAnnot[]
}

/** An annotation the delete stage took off its page */
export interface RemovedAnnot extends RemovedNumbers {
  subtype: AnnotDeleteInput['subtype']
  replaceKey?: string
}

/** Why the delete half of a rewrite cannot go ahead, or the old annotation's origin */
function checkRewriteDelete(
  m: AnnotPdfium,
  doc: number,
  pageCount: number,
  d: AnnotDeleteInput,
): { reason: AnnotRewriteFailure['reason'] } | { origin: RewriteOrigin } {
  if (d.pageIndex < 0 || d.pageIndex >= pageCount) return { reason: 'not-found' }
  const page = m._FPDF_LoadPage(doc, d.pageIndex)
  if (!page) return { reason: 'not-found' }
  try {
    const annot = findMatchingAnnot(m, page, d)
    if (!annot) return { reason: 'not-found' }
    try {
      // A rewrite would leave the replies pointing at nothing (spec S13); a plain
      // delete of the whole annotation is still allowed
      if (annotHasReplies(m, page, annot)) return { reason: 'has-replies' }
      return { origin: readRewriteOrigin(m, annot) }
    } finally {
      m._FPDFPage_CloseAnnot(annot)
    }
  } finally {
    m._FPDF_ClosePage(page)
  }
}

/**
 * applyAnnotDeletes that also handles rewrites (spec S13 "a rewrite is one unit").
 * Deletes carrying a `replaceKey` are checked first: a key goes ahead only when every
 * one of its deletes matches and the annotation has no /IRT replies; otherwise none
 * of its deletes runs and the key is reported. Deletes without a key behave exactly
 * as in applyAnnotDeletes (same order, same bytes). Within one key, deletes naming the
 * same annotation (object number and subtype) count once: a second one would find
 * nothing after the first removed it and fail a key whose annotation is already gone.
 */
export function applyAnnotDeletesWithRewrites(
  bytes: Uint8Array,
  requested: AnnotDeleteInput[],
): Promise<AnnotDeletesOutcome> {
  const seen = new Set<string>()
  const deletes = requested.filter((d) => {
    if (d.replaceKey === undefined) return true
    const id = JSON.stringify([d.replaceKey, d.objNum, d.subtype])
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
  return chainPdfium(async () => {
    const m = (await loadPdfium()) as AnnotPdfium
    return withDocument(m, bytes, async (doc) => {
      const pageCount = m._FPDF_GetPageCount(doc)
      const keyed = new Map<string, AnnotDeleteInput[]>()
      for (const d of deletes) {
        if (d.replaceKey === undefined) continue
        keyed.set(d.replaceKey, [...(keyed.get(d.replaceKey) ?? []), d])
      }
      const rewriteFailures: AnnotRewriteFailure[] = []
      const rewriteOrigins = new Map<string, RewriteOrigin>()
      const refused = new Set<string>()
      for (const [replaceKey, list] of keyed) {
        let origin: RewriteOrigin | undefined
        for (const d of list) {
          const checked = checkRewriteDelete(m, doc, pageCount, d)
          if ('reason' in checked) {
            rewriteFailures.push({
              replaceKey,
              pageIndex: d.pageIndex,
              objNum: d.objNum,
              reason: checked.reason,
            })
            refused.add(replaceKey)
            break
          }
          origin ??= checked.origin
        }
        if (!refused.has(replaceKey)) rewriteOrigins.set(replaceKey, origin ?? {})
      }
      const byPage = new Map<number, AnnotDeleteInput[]>()
      for (const d of deletes) {
        if (d.pageIndex < 0 || d.pageIndex >= pageCount) continue
        if (d.replaceKey !== undefined && refused.has(d.replaceKey)) continue
        byPage.set(d.pageIndex, [...(byPage.get(d.pageIndex) ?? []), d])
      }
      const removed: RemovedAnnot[] = []
      const lost: AnnotDeleteInput[] = []
      for (const [pageIndex, list] of byPage) {
        const page = m._FPDF_LoadPage(doc, pageIndex)
        if (!page) {
          lost.push(...list.filter((d) => d.replaceKey !== undefined))
          continue
        }
        try {
          for (const d of list) {
            const numbers = removeByObjNum(m, page, d) ?? removeByMatch(m, page, d)
            if (numbers) {
              removed.push({
                ...numbers,
                subtype: d.subtype,
                ...(d.replaceKey !== undefined ? { replaceKey: d.replaceKey } : {}),
              })
            } else if (d.replaceKey !== undefined) lost.push(d)
          }
        } finally {
          m._FPDF_ClosePage(page)
        }
      }
      // A checked delete that still found nothing (two deletes of one key addressing
      // the same annotation): the key's drawings must not be written
      for (const d of lost) {
        const replaceKey = d.replaceKey!
        if (refused.has(replaceKey)) continue
        refused.add(replaceKey)
        rewriteOrigins.delete(replaceKey)
        rewriteFailures.push({
          replaceKey,
          pageIndex: d.pageIndex,
          objNum: d.objNum,
          reason: 'not-found',
        })
      }
      const succeededReplaceKeys = new Set([...keyed.keys()].filter((k) => !refused.has(k)))
      return {
        bytes: removed.length > 0 ? saveDoc(m, doc) : bytes,
        succeededReplaceKeys,
        rewriteFailures,
        rewriteOrigins,
        removed,
      }
    })
  })
}

/** Remove annotations on an already-loaded page for the live preview. The preview may
    run after a save rewrote the file, so it uses the same guarded lookup and fallback. */
export function removeMatchingAnnots(m: Pdfium, page: number, deletes: AnnotDeleteInput[]): void {
  for (const d of deletes) {
    if (!removeByObjNum(m, page, d)) removeByMatch(m, page, d)
  }
}
