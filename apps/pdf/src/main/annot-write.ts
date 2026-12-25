/**
 * Small writers every annotation stage of the save shares (save-pdf.ts and the
 * ink-tool writers ink-annot.ts and freetext-annot.ts). Only pdf-lib and shared
 * TS, so they run in the PC main process and in the phone's engine worker alike.
 */
import { PDFArray, PDFHexString, PDFName, PDFString } from 'pdf-lib'
import type { PDFDict, PDFDocument, PDFObject, PDFPage, PDFRef } from 'pdf-lib'
import { VISUAL_SIGNATURE_CONTENT_PREFIX } from '../shared/ipc'
import type { RewriteText } from '../shared/ipc'

/** Epoch ms → PDF date string in local time, e.g. D:20260812175959+08'00' */
export function pdfDateString(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return (
    `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` +
    `${sign}${p(Math.floor(abs / 60))}'${p(abs % 60)}'`
  )
}

/**
 * The page's /Annots. A value that is no array counts as none, as in viewers: pdf-lib's typed
 * lookup throws on it, and one malformed page must not stop work on the others.
 */
export function annotsOf(page: PDFPage): PDFArray | undefined {
  const annots = page.node.lookup(PDFName.of('Annots'))
  return annots instanceof PDFArray ? annots : undefined
}

/** Append an annotation reference to the page's /Annots (created when missing) */
export function appendAnnot(pdfDoc: PDFDocument, page: PDFPage, annotRef: PDFRef): void {
  const existing = annotsOf(page)
  if (existing) existing.push(annotRef)
  else page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([annotRef]))
}

/**
 * Bind a visual signature to its AcroForm field: /GenOfficeFormField names the
 * field and /Contents carries the marker text the reader matches. Nothing is
 * written without a field name.
 */
export function setVisualSignatureMetadata(annot: PDFDict, fieldName: string | undefined): void {
  if (!fieldName) return
  annot.set(PDFName.of('GenOfficeFormField'), PDFHexString.fromText(fieldName))
  annot.set(
    PDFName.of('Contents'),
    PDFHexString.fromText(`${VISUAL_SIGNATURE_CONTENT_PREFIX}${fieldName}`),
  )
}

/**
 * What a rewrite keeps of the annotation it replaces besides its author and dates: the
 * comment written on it, its subject and its name. A text box passes no contents, since
 * its own new text is its /Contents.
 */
export function setRewriteText(annot: PDFDict, text: RewriteText): void {
  if (text.contentsRaw) annot.set(PDFName.of('Contents'), PDFHexString.fromText(text.contentsRaw))
  if (text.subjectRaw) annot.set(PDFName.of('Subj'), PDFHexString.fromText(text.subjectRaw))
  if (text.nameRaw) annot.set(PDFName.of('NM'), stringAsRead(text.nameRaw))
}

/**
 * A text string object as text; undefined for anything else. pdf-lib does not know the
 * UTF-8 form of PDF 2.0 (it starts with EF BB BF), PDFium and pdf.js do, and a delete
 * compares this text with PDFium's.
 */
export function pdfTextOf(value: PDFObject | undefined): string | undefined {
  if (!(value instanceof PDFString) && !(value instanceof PDFHexString)) return undefined
  const bytes = value.asBytes()
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    ? new TextDecoder('utf-8').decode(bytes)
    : value.decodeText()
}

/**
 * A string copied as read (a rewrite's old /T or /CreationDate): a plain literal
 * when it needs no escaping, else UTF-16 hex, so the decoded text stays the same.
 */
export function stringAsRead(s: string): PDFString | PDFHexString {
  return /^[\x20-\x7e]*$/.test(s) && !/[()\\]/.test(s) ? PDFString.of(s) : PDFHexString.fromText(s)
}

/** A line's appearance draws `contents` the way save-pdf.ts writes a measure label */
export function drawsMeasureLabel(appearance: string, contents: string): boolean {
  const start = /\/F1 9 Tf\s[^()]*Tm\s*\(/.exec(appearance)
  if (!start) return false
  let at = start.index + start[0].length
  for (let i = 0; i < contents.length; i++) {
    // the stream keeps one byte of a char beyond ASCII, which may look like an escape or a
    // bracket: any byte will do there
    if (contents.charCodeAt(i) > 0x7e) {
      at++
      continue
    }
    if ('\\()'.includes(contents[i]!) && appearance[at++] !== '\\') return false
    if (appearance[at++] !== contents[i]) return false
  }
  return /^\)\s*Tj/.test(appearance.slice(at, at + 8))
}
