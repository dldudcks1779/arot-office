/**
 * Annotation text box (spec S9, S13 "text box"): writing a FreeText annotation
 * whose appearance is drawn in the app font, and reading saved FreeText
 * annotations (ours and other apps') back.
 *
 * Fonts come from the same places as an inserted text's (text-edit.ts): the
 * chosen edit font (`loadEditFont`, bold file first), else the first fallback
 * face that draws every char (`fallbackFontFor`). Text no face draws is refused
 * before anything is written, as `canDrawText` refuses an insert. The face is
 * cut down with harfbuzz (`subsetTtf`) and embedded as a Type0 / Identity-H
 * font with a ToUnicode map, so viewers draw and extract the text as written.
 *
 * On the phone this module runs in the PDF engine worker on the Node stand-ins:
 * the edit-font paths and the fallback path hold the bundled app fonts, and
 * hb-subset.wasm must be loaded, exactly as for text inserts (engine/core.ts
 * `ensureTextSupport`, before the first font read: text-edit.ts caches misses).
 *
 * The save (save-pdf.ts) calls `writeFreeTextAnnots` once per request, after
 * its other drawings, with every text box of the request.
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import type { PDFDocument, PDFObject, PDFPage } from 'pdf-lib'
import {
  annotsOf,
  appendAnnot,
  pdfDateString,
  pdfTextOf,
  setRewriteText,
  stringAsRead,
} from './annot-write'
import { fontCoversText, mappedGlyph } from './font-cmap'
import { isTruetype } from './font-locate'
import { identityCffCharset, subsetTtf } from './font-subset'
import { visibleBoxOf } from './page-margin'
import { canDrawText, fallbackFontFor, loadEditFont, visualLine } from './text-edit'
import { wrapTextMeasured } from '../renderer/text-wrap'
import { fnv1a64Hex } from '../shared/ink-fingerprint'
import { FREETEXT_FONT_NAMES, GENOFFICE_INK_KEYS, SYNTHETIC_BOLD_STROKE_EM } from '../shared/ipc'
import type { DrawingInput, FreeTextFontId } from '../shared/ipc'

export type FreeTextDrawing = Extract<DrawingInput, { kind: 'freetext' }>

/** Inset of the text from each edge of the box, in pt (the preview must match) */
export const FREETEXT_PADDING_PT = 2
/** Line pitch as a multiple of the font size (text-edit.ts LINE_GAP, CSS line-height) */
export const FREETEXT_LINE_HEIGHT = 1.2

/** /T of a new annotation without a user-set author (save-pdf.ts DEFAULT_ANNOT_AUTHOR) */
const DEFAULT_AUTHOR = 'GenOffice'

export type FreeTextSkipReason =
  /** Malformed box: rect, size, color or font id */
  | 'invalid'
  /** Nothing but whitespace */
  | 'empty-text'
  /** Some char is in no available face (the insert's rule) */
  | 'undrawable'
  /** The face could not be subset or embedded */
  | 'embed-failed'

export interface FreeTextWriteItem {
  page: PDFPage
  drawing: FreeTextDrawing
}

export interface FreeTextWriteOptions {
  /** /T of a new box; empty or absent → "GenOffice" (request.annotationAuthor) */
  author?: string
  /** Save time for /M of a rewritten box (tests pin it); absent → now */
  nowMs?: number
}

export interface FreeTextWriteResult {
  /** Index into the items, and the registered annotation (already in the page /Annots) */
  written: { index: number; ref: PDFRef }[]
  skipped: { index: number; pageIndex: number; reason: FreeTextSkipReason }[]
}

/**
 * Whether the box's text can be written at all: the chosen font (its bold
 * file when bold), else any fallback face, draws every char. The same answer
 * as text-edit.ts `canDrawText` for an insert.
 */
export function canDrawFreeText(text: string, font: FreeTextFontId, bold: boolean): boolean {
  return canDrawText(text, font, bold, false)
}

// ── font tables ──

/** The few sfnt tables the appearance and the font dictionaries need */
class FaceTables {
  readonly upm: number
  readonly ascent: number
  readonly descent: number
  readonly bbox: [number, number, number, number]
  readonly capHeight: number
  readonly psName: string
  private readonly hmtx: number
  private readonly hMetrics: number

  constructor(private readonly b: Buffer) {
    const head = this.table('head')
    const hhea = this.table('hhea')
    const hmtx = this.table('hmtx')
    if (head < 0 || hhea < 0 || hmtx < 0) throw new Error('font lacks head/hhea/hmtx')
    this.upm = b.readUInt16BE(head + 18) || 1000
    this.bbox = [
      b.readInt16BE(head + 36),
      b.readInt16BE(head + 38),
      b.readInt16BE(head + 40),
      b.readInt16BE(head + 42),
    ]
    this.ascent = b.readInt16BE(hhea + 4)
    this.descent = b.readInt16BE(hhea + 6)
    this.hMetrics = b.readUInt16BE(hhea + 34)
    this.hmtx = hmtx
    const os2 = this.table('OS/2')
    this.capHeight =
      os2 >= 0 && b.readUInt16BE(os2) >= 2 && os2 + 90 <= b.length
        ? b.readInt16BE(os2 + 88)
        : Math.round(this.ascent * 0.7)
    this.psName = this.postScriptName()
  }

  /** Advance of a glyph in font units */
  advance(gid: number): number {
    const i = Math.min(gid, Math.max(0, this.hMetrics - 1))
    return this.b.readUInt16BE(this.hmtx + i * 4)
  }

  private table(tag: string): number {
    const n = this.b.readUInt16BE(4)
    for (let i = 0; i < n; i++) {
      const rec = 12 + i * 16
      if (this.b.toString('latin1', rec, rec + 4) === tag) return this.b.readUInt32BE(rec + 8)
    }
    return -1
  }

  /** name ID 6, reduced to the chars a PDF name can carry plainly; '' when absent */
  private postScriptName(): string {
    const name = this.table('name')
    if (name < 0) return ''
    const count = this.b.readUInt16BE(name + 2)
    const strings = name + this.b.readUInt16BE(name + 4)
    for (let i = 0; i < count; i++) {
      const rec = name + 6 + i * 12
      const platform = this.b.readUInt16BE(rec)
      if (this.b.readUInt16BE(rec + 6) !== 6 || (platform !== 1 && platform !== 3)) continue
      const len = this.b.readUInt16BE(rec + 8)
      const at = strings + this.b.readUInt16BE(rec + 10)
      if (at + len > this.b.length) continue
      let s = ''
      if (platform === 3) {
        for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(this.b.readUInt16BE(at + k))
      } else s = this.b.toString('latin1', at, at + len)
      s = s.replace(/[^A-Za-z0-9_.-]/g, '')
      if (s) return s
    }
    return ''
  }
}

// ── embedding ──

interface EmbeddedFace {
  ref: PDFRef
  tables: FaceTables
  /** Subset bytes: their cmap maps a codepoint to the glyph the content stream names */
  bytes: Buffer
}

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0')

function utf16Hex(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) out += hex4(s.charCodeAt(i))
  return out
}

/** Six capital letters, stable for the same subset (the PDF subset-tag form) */
function subsetTag(seed: string): string {
  const h = fnv1a64Hex(seed)
  let tag = ''
  for (let i = 0; i < 6; i++)
    tag += String.fromCharCode(65 + (parseInt(h.slice(i * 2, i * 2 + 2), 16) % 26))
  return tag
}

function toUnicodeCMap(map: Map<number, string>): string {
  const entries = [...map.entries()].sort((a, b) => a[0] - b[0])
  const blocks: string[] = []
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100)
    blocks.push(
      `${chunk.length} beginbfchar\n` +
        chunk.map(([gid, s]) => `<${hex4(gid)}> <${utf16Hex(s)}>`).join('\n') +
        '\nendbfchar',
    )
  }
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n')
}

/**
 * Subset `font` to `text` and register it as a Type0 font: CIDFontType2 with
 * FontFile2 for TrueType outlines, CIDFontType0 with an OpenType FontFile3 for
 * CFF ones (charset made identity, text-edit.ts's rule for PDFium inserts).
 */
async function embedFace(
  pdfDoc: PDFDocument,
  font: Buffer,
  text: string,
  fallbackName: string,
): Promise<EmbeddedFace> {
  const subset = await subsetTtf(font, text)
  let bytes: Buffer
  try {
    bytes = identityCffCharset(subset)
  } catch (err) {
    if (!isTruetype(subset)) throw err
    bytes = subset
  }
  const tables = new FaceTables(bytes)
  const truetype = isTruetype(bytes)
  const ctx = pdfDoc.context
  const scale = 1000 / tables.upm
  const gids = new Map<number, string>()
  for (const ch of text) {
    if (ch === '\n') continue
    const gid = mappedGlyph(bytes, ch.codePointAt(0)!)
    if (gid && !gids.has(gid)) gids.set(gid, ch)
  }
  const widths: (number | number[])[] = []
  for (const gid of [...gids.keys()].sort((a, b) => a - b)) {
    widths.push(gid, [Math.round(tables.advance(gid) * scale)])
  }
  const baseFont = `${subsetTag(`${text}\u0000${tables.psName}`)}+${tables.psName || fallbackName}`
  const fontFile = ctx.register(
    ctx.flateStream(bytes, truetype ? { Length1: bytes.length } : { Subtype: 'OpenType' }),
  )
  const descriptor = ctx.register(
    ctx.obj({
      Type: 'FontDescriptor',
      FontName: baseFont,
      Flags: 4,
      FontBBox: tables.bbox.map((v) => Math.round(v * scale)),
      ItalicAngle: 0,
      Ascent: Math.round(tables.ascent * scale),
      Descent: Math.round(tables.descent * scale),
      CapHeight: Math.round(tables.capHeight * scale),
      StemV: 80,
      [truetype ? 'FontFile2' : 'FontFile3']: fontFile,
    }),
  )
  const cidFont = ctx.obj({
    Type: 'Font',
    Subtype: truetype ? 'CIDFontType2' : 'CIDFontType0',
    BaseFont: baseFont,
    CIDSystemInfo: {
      Registry: PDFString.of('Adobe'),
      Ordering: PDFString.of('Identity'),
      Supplement: 0,
    },
    FontDescriptor: descriptor,
    DW: 1000,
    W: widths,
  })
  if (truetype) cidFont.set(PDFName.of('CIDToGIDMap'), PDFName.of('Identity'))
  const ref = ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'Type0',
      BaseFont: baseFont,
      Encoding: 'Identity-H',
      DescendantFonts: [ctx.register(cidFont)],
      ToUnicode: ctx.register(ctx.flateStream(toUnicodeCMap(gids))),
    }),
  )
  return { ref, tables, bytes }
}

// ── writing ──

/** Up to three decimals, no "-0" */
function n(v: number): string {
  const r = Math.round(v * 1000) / 1000
  return Object.is(r, -0) ? '0' : String(r)
}

const round2 = (v: number) => Math.round(v * 100) / 100

function validBox(d: FreeTextDrawing): boolean {
  const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
  if (!Array.isArray(d.rect) || d.rect.length !== 4 || !d.rect.every(finite)) return false
  const [x1, y1, x2, y2] = d.rect
  if (Math.abs(x2 - x1) < 1 || Math.abs(y2 - y1) < 1) return false
  if (!finite(d.fontSize) || d.fontSize <= 0) return false
  if (!Array.isArray(d.color) || d.color.length !== 3) return false
  if (!d.color.every((c) => finite(c) && c >= 0 && c <= 1)) return false
  if (typeof d.text !== 'string') return false
  return Object.prototype.hasOwnProperty.call(FREETEXT_FONT_NAMES, d.font)
}

/**
 * Why `writeFreeTextAnnots` would skip this box, judged before anything is written
 * (the save checks a rewrite's box before deleting the old one), or null when it
 * would be drawn. Only an embedding failure cannot be foreseen here.
 */
export function freeTextProblem(d: FreeTextDrawing): FreeTextSkipReason | null {
  if (!validBox(d)) return 'invalid'
  if (!d.text.trim()) return 'empty-text'
  return resolveFace(d.text, d.font, d.bold) ? null : 'undrawable'
}

/** The face a box draws with: the chosen font (bold file first), else a fallback */
function resolveFace(
  text: string,
  font: FreeTextFontId,
  bold: boolean,
): { bytes: Buffer; syntheticBold: boolean } | null {
  const drawn = text.replace(/\n/g, '')
  for (const style of bold ? (['bold', 'regular'] as const) : (['regular'] as const)) {
    const bytes = loadEditFont(font, style)
    if (bytes && fontCoversText(bytes, drawn)) {
      return { bytes, syntheticBold: bold && style !== 'bold' }
    }
  }
  const fallback = fallbackFontFor(drawn)
  return fallback ? { bytes: fallback, syntheticBold: bold } : null
}

/** Page /Rotate as 0, 90, 180 or 270 */
function pageRotation(page: PDFPage): number {
  return (((Math.round(page.getRotation().angle / 90) * 90) % 360) + 360) % 360
}

/** Form matrix turning the text upright on screen for the page's rotation (text-edit.ts textInsertAxes) */
const ROTATION_MATRIX: Record<number, number[] | undefined> = {
  90: [0, 1, -1, 0, 0, 0],
  180: [-1, 0, 0, -1, 0, 0],
  270: [0, -1, 1, 0, 0, 0],
}

/** The box's text wrapped to its width with the face it is drawn in */
function layoutLines(d: FreeTextDrawing, face: EmbeddedFace, width: number): string[] {
  const { tables, bytes } = face
  const advancePt = (s: string) => {
    let w = 0
    for (const ch of s) w += tables.advance(mappedGlyph(bytes, ch.codePointAt(0)!))
    return (w / tables.upm) * d.fontSize
  }
  const inner = Math.max(1, width - 2 * FREETEXT_PADDING_PT)
  return d.text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .flatMap((p) => (p.trim() ? wrapTextMeasured(p, inner, advancePt) : ['']))
}

/**
 * How much taller the box must be for `lineCount` lines, 0 when they fit. The screen
 * measures with the browser's fonts, and one char outside the chosen font moves the whole
 * text to a wider fallback face here, so there can be more lines than the box was made for.
 */
function missingHeight(lineCount: number, fontSize: number, height: number): number {
  const text = lineCount * fontSize * FREETEXT_LINE_HEIGHT
  // a tight box keeps its size as long as every line lies inside it
  if (FREETEXT_PADDING_PT + text <= height + 0.01) return 0
  return round2(text + 2 * FREETEXT_PADDING_PT - height)
}

/**
 * The rect grown by `extra` on the side that is the bottom on screen for the page's rotation.
 * Lines below the page's edge would be lost, so a box that passes it moves up, as far as the
 * top of the page lets it.
 */
function grownDown(rect: readonly number[], rotate: number, extra: number, page: PDFPage) {
  const axis = rotate % 180 === 0 ? 1 : 0
  /** Which way is down on screen along that axis */
  const down = rotate === 90 || rotate === 180 ? 1 : -1
  const out = [...rect]
  out[axis + (down > 0 ? 2 : 0)]! += down * extra
  const box = visibleBoxOf(page)
  if (box) {
    const start = out[axis]! - box[axis]!
    const end = box[axis + 2]! - out[axis + 2]!
    // the free space beyond the box's shown bottom (below 0: how far it sticks out) and top
    const [below, above] = down > 0 ? [end, start] : [start, end]
    const up = Math.max(0, Math.min(-below, above))
    out[axis]! -= down * up
    out[axis + 2]! -= down * up
  }
  return out.map(round2)
}

/** The appearance's content stream: the laid-out lines, top to bottom */
function appearanceOps(
  d: FreeTextDrawing,
  face: EmbeddedFace,
  syntheticBold: boolean,
  lines: readonly string[],
  width: number,
  height: number,
): string {
  const { tables, bytes } = face
  const size = d.fontSize
  const pitch = size * FREETEXT_LINE_HEIGHT
  // The baseline sits where CSS puts it with this line-height: half the leading,
  // then the ascent (hhea, as browsers read it)
  const asc = tables.ascent / tables.upm
  const desc = -tables.descent / tables.upm
  const firstBaseline =
    height - FREETEXT_PADDING_PT - ((FREETEXT_LINE_HEIGHT - (asc + desc)) / 2 + asc) * size
  const [r, g, b] = d.color.map(n)
  const ops = [
    'q',
    `0 0 ${n(width)} ${n(height)} re W n`,
    'BT',
    `/F1 ${n(size)} Tf`,
    `${r} ${g} ${b} rg`,
  ]
  if (syntheticBold) {
    ops.push(`2 Tr ${n(size * SYNTHETIC_BOLD_STROKE_EM)} w 1 j ${r} ${g} ${b} RG`)
  }
  lines.forEach((line, i) => {
    if (!line) return
    let glyphs = ''
    for (const ch of visualLine(line)) glyphs += hex4(mappedGlyph(bytes, ch.codePointAt(0)!))
    ops.push(`1 0 0 1 ${n(FREETEXT_PADDING_PT)} ${n(firstBaseline - i * pitch)} Tm`)
    ops.push(`<${glyphs}> Tj`)
  })
  ops.push('ET', 'Q')
  return ops.join('\n')
}

/**
 * Write annotation text boxes (spec S13 "text box") and append them to their
 * pages' /Annots in item order. Each face is subset and embedded once for all
 * the boxes drawn with it. A box that cannot be written is skipped with its
 * reason and nothing of it lands in the document; the rest are still written.
 *
 * Author and time (spec S13): a new box gets /T = `author` (default
 * "GenOffice") and no dates, like the other drawings. A rewrite (`replaces`)
 * copies the old /T and /CreationDate text unchanged, writes neither when the
 * old box had none, and sets /M to the save time.
 */
export async function writeFreeTextAnnots(
  pdfDoc: PDFDocument,
  items: readonly FreeTextWriteItem[],
  opts: FreeTextWriteOptions = {},
): Promise<FreeTextWriteResult> {
  const result: FreeTextWriteResult = { written: [], skipped: [] }
  const skip = (index: number, reason: FreeTextSkipReason) =>
    result.skipped.push({ index, pageIndex: items[index]!.drawing.pageIndex, reason })

  // Resolve every box's face first, then embed each face once over the merged text
  const planned: { index: number; face: Buffer; syntheticBold: boolean }[] = []
  const faces = new Map<Buffer, { text: string; name: string; boxes: number[] }>()
  items.forEach(({ drawing: d }, index) => {
    if (!validBox(d)) return skip(index, 'invalid')
    if (!d.text.trim()) return skip(index, 'empty-text')
    const resolved = resolveFace(d.text, d.font, d.bold)
    if (!resolved) return skip(index, 'undrawable')
    planned.push({ index, face: resolved.bytes, syntheticBold: resolved.syntheticBold })
    let entry = faces.get(resolved.bytes)
    if (!entry) {
      entry = { text: '', name: `GenOffice${FREETEXT_FONT_NAMES[d.font]}`, boxes: [] }
      faces.set(resolved.bytes, entry)
    }
    entry.text += d.text.replace(/\n/g, '')
    entry.boxes.push(index)
  })
  const embedded = new Map<Buffer, EmbeddedFace | null>()
  for (const [bytes, { text, name }] of faces) {
    try {
      embedded.set(bytes, await embedFace(pdfDoc, bytes, text, name))
    } catch (err) {
      console.warn('[pdf] text box font could not be embedded:', err)
      embedded.set(bytes, null)
    }
  }

  const failed = new Set<number>()
  for (const { index, face: bytes, syntheticBold } of planned) {
    const face = embedded.get(bytes)
    if (!face) {
      skip(index, 'embed-failed')
      failed.add(index)
      continue
    }
    const { page, drawing: d } = items[index]!
    const ctx = pdfDoc.context
    const [x1, y1, x2, y2] = d.rect.map(round2) as [number, number, number, number]
    let rect = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]
    const rotate = pageRotation(page)
    /** Width and height of the box as shown */
    const shown = (): [number, number] => {
      const w = rect[2]! - rect[0]!
      const h = rect[3]! - rect[1]!
      return rotate % 180 === 0 ? [w, h] : [h, w]
    }
    const lines = layoutLines(d, face, shown()[0])
    const extra = missingHeight(lines.length, d.fontSize, shown()[1])
    if (extra > 0) rect = grownDown(rect, rotate, extra, page)
    const [vw, vh] = shown()
    const matrix = ROTATION_MATRIX[rotate]
    const ap = ctx.stream(appearanceOps(d, face, syntheticBold, lines, vw, vh), {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, vw, vh],
      ...(matrix ? { Matrix: matrix } : {}),
      Resources: { Font: { F1: face.ref } },
    })
    const [r, g, b] = d.color.map((c) => Math.round(c * 10000) / 10000) as [number, number, number]
    const annot = ctx.obj({
      Type: 'Annot',
      Subtype: 'FreeText',
      Rect: rect,
      F: 4,
      P: page.ref,
      BS: { W: 0 },
      AP: { N: ctx.register(ap) },
    })
    annot.set(PDFName.of('Contents'), PDFHexString.fromText(d.text))
    annot.set(
      PDFName.of('DA'),
      PDFString.of(`/Helv ${n(d.fontSize)} Tf ${n(r)} ${n(g)} ${n(b)} rg`),
    )
    annot.set(
      PDFName.of(GENOFFICE_INK_KEYS.text),
      ctx.obj({
        V: 1,
        Font: FREETEXT_FONT_NAMES[d.font],
        Bold: d.bold ? PDFBool.True : PDFBool.False,
        Size: d.fontSize,
        Color: [r, g, b],
      }),
    )
    if (d.replaces !== undefined) {
      if (typeof d.authorRaw === 'string') annot.set(PDFName.of('T'), stringAsRead(d.authorRaw))
      if (typeof d.creationDateRaw === 'string') {
        annot.set(PDFName.of('CreationDate'), stringAsRead(d.creationDateRaw))
      }
      annot.set(PDFName.of('M'), PDFString.of(pdfDateString(opts.nowMs ?? Date.now())))
      setRewriteText(annot, { subjectRaw: d.subjectRaw, nameRaw: d.nameRaw })
    } else {
      annot.set(PDFName.of('T'), PDFHexString.fromText(opts.author || DEFAULT_AUTHOR))
    }
    const ref = ctx.register(annot)
    appendAnnot(pdfDoc, page, ref)
    result.written.push({ index, ref })
  }
  result.skipped.sort((a, b) => a.index - b.index)
  return result
}

// ── reading ──

/** Style our writer left in /GenOfficeText */
export interface FreeTextOwnStyle {
  font: FreeTextFontId
  bold: boolean
  fontSize: number
  color: [number, number, number]
}

/** What /DA says (the style other apps draw with); null where it says nothing usable */
export interface FreeTextDaStyle {
  fontSize: number | null
  color: [number, number, number] | null
}

export interface SavedFreeTextAnnot {
  pageIndex: number
  /** Object number of the annotation dictionary (annot-delete.ts addresses it) */
  objNum: number
  /** Normalized [x1,y1,x2,y2], PDF user space */
  rect: [number, number, number, number]
  /** /Contents ('' when absent) */
  text: string
  /** A valid /GenOfficeText (version 1); null for other apps' boxes */
  ours: FreeTextOwnStyle | null
  da: FreeTextDaStyle
  /** /T text as stored, for a rewrite's DrawBase.authorRaw; absent when there is none */
  authorRaw?: string
  /** /CreationDate text as stored, for a rewrite's creationDateRaw; absent when there is none */
  creationDateRaw?: string
  /** Some annotation of the page replies to this one (/IRT): whole-delete only */
  hasReplies: boolean
}

const FONT_ID_OF = Object.fromEntries(
  Object.entries(FREETEXT_FONT_NAMES).map(([id, name]) => [name, id as FreeTextFontId]),
) as Record<string, FreeTextFontId | undefined>

const numberOf = (obj: PDFObject | undefined): number | undefined =>
  obj instanceof PDFNumber && Number.isFinite(obj.asNumber()) ? obj.asNumber() : undefined

/**
 * Size and color of a default-appearance string (`/Helv 12 Tf 0 0 1 rg`):
 * the last Tf size, and the last fill color in rg, g or k (CMYK naively
 * converted to RGB).
 */
export function parseDefaultAppearance(da: string | undefined): FreeTextDaStyle {
  const out: FreeTextDaStyle = { fontSize: null, color: null }
  if (!da) return out
  const tokens = da.trim().split(/\s+/)
  const nums = (at: number, count: number): number[] | null => {
    const vals = tokens.slice(at - count, at).map(Number)
    return vals.length === count && vals.every(Number.isFinite) ? vals : null
  }
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  tokens.forEach((t, i) => {
    if (t === 'Tf') {
      const v = nums(i, 1)
      if (v && v[0]! > 0) out.fontSize = v[0]!
    } else if (t === 'rg') {
      const v = nums(i, 3)
      if (v) out.color = v.map(clamp) as [number, number, number]
    } else if (t === 'g') {
      const v = nums(i, 1)
      if (v) out.color = [clamp(v[0]!), clamp(v[0]!), clamp(v[0]!)]
    } else if (t === 'k') {
      const v = nums(i, 4)
      if (v) {
        const [c, m, y, k] = v.map(clamp) as [number, number, number, number]
        out.color = [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
      }
    }
  })
  return out
}

function ownStyle(dict: PDFDict): FreeTextOwnStyle | null {
  const gen = dict.lookup(PDFName.of(GENOFFICE_INK_KEYS.text))
  if (!(gen instanceof PDFDict) || numberOf(gen.lookup(PDFName.of('V'))) !== 1) return null
  const fontName = gen.lookup(PDFName.of('Font'))
  const font = fontName instanceof PDFName ? FONT_ID_OF[fontName.decodeText()] : undefined
  const bold = gen.lookup(PDFName.of('Bold'))
  const size = numberOf(gen.lookup(PDFName.of('Size')))
  const color = gen.lookup(PDFName.of('Color'))
  if (!font || !(bold instanceof PDFBool) || size === undefined || size <= 0) return null
  if (!(color instanceof PDFArray) || color.size() !== 3) return null
  const rgb = color.asArray().map((c) => numberOf(c))
  if (!rgb.every((c): c is number => c !== undefined && c >= 0 && c <= 1)) return null
  return { font, bold: bold.asBoolean(), fontSize: size, color: rgb as [number, number, number] }
}

/**
 * The FreeText annotations of one page, in /Annots order. Only indirect
 * annotations are listed: a direct one has no object number to address.
 */
export function readFreeTextAnnots(pdfDoc: PDFDocument, pageIndex: number): SavedFreeTextAnnot[] {
  const page = pdfDoc.getPages()[pageIndex]
  if (!page) return []
  const annots = annotsOf(page)
  if (!annots) return []
  const entries: { ref: PDFRef | null; dict: PDFDict }[] = []
  for (let i = 0; i < annots.size(); i++) {
    const raw = annots.get(i)
    const dict = pdfDoc.context.lookup(raw)
    if (dict instanceof PDFDict) entries.push({ ref: raw instanceof PDFRef ? raw : null, dict })
  }
  const repliedTo = new Set<number>()
  for (const { dict } of entries) {
    const irt = dict.get(PDFName.of('IRT'))
    if (irt instanceof PDFRef) repliedTo.add(irt.objectNumber)
  }
  const out: SavedFreeTextAnnot[] = []
  for (const { ref, dict } of entries) {
    if (!ref) continue
    const subtype = dict.lookup(PDFName.of('Subtype'))
    if (!(subtype instanceof PDFName) || subtype.decodeText() !== 'FreeText') continue
    const rectArr = dict.lookup(PDFName.of('Rect'))
    if (!(rectArr instanceof PDFArray)) continue
    const nums = rectArr.asArray().map((v) => numberOf(pdfDoc.context.lookup(v)) ?? NaN)
    if (nums.length !== 4 || !nums.every(Number.isFinite)) continue
    const [x1, y1, x2, y2] = nums as [number, number, number, number]
    const item: SavedFreeTextAnnot = {
      pageIndex,
      objNum: ref.objectNumber,
      rect: [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)],
      text: pdfTextOf(dict.lookup(PDFName.of('Contents'))) ?? '',
      ours: ownStyle(dict),
      da: parseDefaultAppearance(pdfTextOf(dict.lookup(PDFName.of('DA')))),
      hasReplies: repliedTo.has(ref.objectNumber),
    }
    const author = pdfTextOf(dict.lookup(PDFName.of('T')))
    if (author !== undefined) item.authorRaw = author
    const created = pdfTextOf(dict.lookup(PDFName.of('CreationDate')))
    if (created !== undefined) item.creationDateRaw = created
    out.push(item)
  }
  return out
}
