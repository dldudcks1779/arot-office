import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import type { PDFContext } from 'pdf-lib'
import { findMatchingAnnot } from './annot-delete'
import type { AnnotDeletesOutcome, AnnotPdfium } from './annot-delete'
import { annotsOf } from './annot-write'
import { chainPdfium, loadPdfium, withDocument } from './text-edit'
import { inkFingerprint, roundInkPaths } from '../shared/ink-fingerprint'
import type {
  AnnotMoveFailure,
  AnnotMoveInput,
  DrawingInput,
  SavedDrawnSubtype,
} from '../shared/ipc'
import { GENOFFICE_INK_KEYS } from '../shared/ipc'

type RewriteDrawing = Extract<DrawingInput, { replaces?: string }>

/** Fields only the file fills: a screen's values may be out of date */
const ORIGIN_FIELDS = [
  'authorRaw',
  'creationDateRaw',
  'contentsRaw',
  'subjectRaw',
  'nameRaw',
] as const

/**
 * The drawings of a save after its delete stage (spec S13 "a rewrite is one unit"):
 * a drawing whose `replaces` key did not succeed is dropped, so the old and the new
 * annotation never both stay; a drawing of a succeeded key takes the old
 * annotation's /T and /CreationDate as the file has them (a key the old one lacked
 * is removed). The first drawing of a key also takes the old comment, subject and name,
 * and the label when a measuring line is redrawn as a line (what is no longer such a line
 * drops the label: it would read as somebody's comment); `carried` holds the keys
 * whose first drawing was seen, for a caller that passes the drawings one by one.
 * Drawings that are not rewrites pass through as the same objects, and the same array
 * comes back when no drawing is a rewrite.
 */
export function selectRewriteDrawings(
  drawings: DrawingInput[],
  outcome: Pick<AnnotDeletesOutcome, 'succeededReplaceKeys' | 'rewriteOrigins'>,
  carried: Set<string> = new Set(),
): DrawingInput[] {
  const replacesOf = (d: DrawingInput) => ('replaces' in d ? d.replaces : undefined)
  if (!drawings.some((d) => replacesOf(d) !== undefined)) return drawings
  const out: DrawingInput[] = []
  for (const d of drawings) {
    const key = replacesOf(d)
    if (key === undefined) {
      out.push(d)
      continue
    }
    if (!outcome.succeededReplaceKeys.has(key)) continue
    const origin = outcome.rewriteOrigins.get(key) ?? {}
    const copy = { ...d } as RewriteDrawing
    for (const field of ORIGIN_FIELDS) delete copy[field]
    if (origin.authorRaw !== undefined) copy.authorRaw = origin.authorRaw
    if (origin.creationDateRaw !== undefined) copy.creationDateRaw = origin.creationDateRaw
    if (carried.has(key)) {
      out.push(copy)
      continue
    }
    carried.add(key)
    // a measuring line's /Contents is the label it is drawn with, not a comment on it
    if (origin.contentsRaw !== undefined && copy.kind !== 'measure' && !origin.measure)
      copy.contentsRaw = origin.contentsRaw
    if (origin.subjectRaw !== undefined) copy.subjectRaw = origin.subjectRaw
    if (origin.nameRaw !== undefined) copy.nameRaw = origin.nameRaw
    out.push(
      copy.kind === 'line' && origin.measure && origin.contentsRaw !== undefined
        ? { ...copy, kind: 'measure', label: origin.contentsRaw }
        : copy,
    )
  }
  return out
}

/** Result of the in-place move stage */
export interface AnnotMovesOutcome {
  bytes: Uint8Array
  /** Moves not applied, in request order; their annotations stay where they were */
  failures: AnnotMoveFailure[]
}

/** /Subtype name of each saved drawn subtype */
const SUBTYPE_NAME: Record<SavedDrawnSubtype, string> = {
  ink: 'Ink',
  square: 'Square',
  circle: 'Circle',
  line: 'Line',
  polygon: 'Polygon',
  polyline: 'PolyLine',
  freetext: 'FreeText',
}

/** Drop the float noise of a sum (100.1 + 5.3) without moving the point visibly */
const clean = (value: number): number => {
  const rounded = Math.round(value * 1e6) / 1e6
  return Object.is(rounded, -0) ? 0 : rounded
}

/** Numbers of an array, or null when an entry is not a number */
function numbersOf(arr: PDFArray): number[] | null {
  const out: number[] = []
  for (let i = 0; i < arr.size(); i++) {
    const v = arr.lookup(i)
    if (!(v instanceof PDFNumber)) return null
    out.push(v.asNumber())
  }
  return out
}

/** A flat [x y x y …] list shifted by (dx, dy) */
const shiftFlat = (values: number[], dx: number, dy: number): number[] =>
  values.map((v, i) => v + (i % 2 === 0 ? dx : dy))

/** Shift a flat coordinate array entry of `dict` in place of the old one */
function shiftFlatKey(context: PDFContext, dict: PDFDict, key: string, dx: number, dy: number) {
  const arr = dict.lookupMaybe(PDFName.of(key), PDFArray)
  const values = arr && numbersOf(arr)
  if (!values) return
  dict.set(PDFName.of(key), context.obj(shiftFlat(values, dx, dy).map(clean)))
}

/** Arrays of flat coordinate arrays (/InkList, /Path), or null when malformed */
function pathsOf(arr: PDFArray): number[][] | null {
  const out: number[][] = []
  for (let i = 0; i < arr.size(); i++) {
    const path = arr.lookup(i)
    const values = path instanceof PDFArray ? numbersOf(path) : null
    if (!values) return null
    out.push(values)
  }
  return out
}

const textOf = (v: unknown): string | undefined =>
  v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined

/**
 * Shift /InkList. Ink this app wrote (a /GenOfficeInk whose /FP still matches the
 * ink list) keeps its fresh-write form: coordinates rounded like the save and a new
 * /FP, so the per-point widths survive the move. A stale /FP (another app changed
 * the ink list) stays as it was.
 */
function shiftInkList(context: PDFContext, dict: PDFDict, dx: number, dy: number): void {
  const arr = dict.lookupMaybe(PDFName.of('InkList'), PDFArray)
  const paths = arr && pathsOf(arr)
  if (!paths) return
  const moved = paths.map((p) => shiftFlat(p, dx, dy))
  const ours = dict.lookupMaybe(PDFName.of(GENOFFICE_INK_KEYS.ink), PDFDict)
  const fp = ours && textOf(ours.lookup(PDFName.of('FP')))
  if (ours && fp !== undefined && fp === inkFingerprint(paths)) {
    const rounded = roundInkPaths(moved)
    dict.set(PDFName.of('InkList'), context.obj(rounded))
    ours.set(PDFName.of('FP'), PDFString.of(inkFingerprint(rounded)))
    return
  }
  dict.set(PDFName.of('InkList'), context.obj(moved.map((p) => p.map(clean))))
}

/** Shift every position key of an annotation; the appearance stream is left alone
    (a viewer maps its /BBox onto the moved /Rect). */
function shiftAnnot(context: PDFContext, dict: PDFDict, dx: number, dy: number): void {
  shiftFlatKey(context, dict, 'Rect', dx, dy)
  shiftInkList(context, dict, dx, dy)
  shiftFlatKey(context, dict, 'L', dx, dy)
  shiftFlatKey(context, dict, 'Vertices', dx, dy)
  // FreeText callout line
  shiftFlatKey(context, dict, 'CL', dx, dy)
  // PDF 2.0 curved polygon / polyline outline
  const path = dict.lookupMaybe(PDFName.of('Path'), PDFArray)
  const segments = path && pathsOf(path)
  if (segments) {
    dict.set(PDFName.of('Path'), context.obj(segments.map((s) => shiftFlat(s, dx, dy).map(clean))))
  }
}

interface ResolvedMove {
  moveIndex: number
  move: AnnotMoveInput
  objNum: number
}

/** PDFium stage: the object number of the annotation each move addresses, matched
    like a delete (object number + subtype + /Rect, and /Contents when given). */
function resolveMoves(
  bytes: Uint8Array,
  moves: { moveIndex: number; move: AnnotMoveInput }[],
  fail: (moveIndex: number, reason: string) => void,
): Promise<ResolvedMove[]> {
  return chainPdfium(async () => {
    const m = (await loadPdfium()) as AnnotPdfium
    return withDocument(m, bytes, async (doc) => {
      const pageCount = m._FPDF_GetPageCount(doc)
      const byPage = new Map<number, { moveIndex: number; move: AnnotMoveInput }[]>()
      for (const entry of moves) {
        const { pageIndex } = entry.move
        if (pageIndex < 0 || pageIndex >= pageCount) fail(entry.moveIndex, 'not-found')
        else byPage.set(pageIndex, [...(byPage.get(pageIndex) ?? []), entry])
      }
      const resolved: ResolvedMove[] = []
      for (const [pageIndex, list] of byPage) {
        const page = m._FPDF_LoadPage(doc, pageIndex)
        if (!page) {
          for (const entry of list) fail(entry.moveIndex, 'not-found')
          continue
        }
        const taken = new Set<number>()
        try {
          for (const { moveIndex, move } of list) {
            const annot = findMatchingAnnot(m, page, move)
            if (!annot) {
              fail(moveIndex, 'not-found')
              continue
            }
            const objNum = m._EPDFAnnot_GetObjectNumber(annot)
            m._FPDFPage_CloseAnnot(annot)
            // A direct dictionary in /Annots has no number to find it by later
            if (objNum <= 0) fail(moveIndex, 'not-addressable')
            else if (taken.has(objNum)) fail(moveIndex, 'duplicate')
            else {
              taken.add(objNum)
              resolved.push({ moveIndex, move, objNum })
            }
          }
        } finally {
          m._FPDF_ClosePage(page)
        }
      }
      return resolved
    })
  })
}

/**
 * Move saved annotations in place (spec S13 "in-place move"): /Rect, the coordinate
 * key (/InkList, /L, /Vertices, and /CL, /Path when present) and /GenOfficeInk /FP
 * shift by (dx, dy). The appearance stream, /NM, /Popup, the author, the object
 * number and the stacking order stay, so another app's drawing keeps its own look.
 *
 * PDFium finds each annotation like a delete; pdf-lib then edits the found object by
 * its number in the same bytes (PDFium cannot write into the nested /GenOfficeInk,
 * and pdf-lib keeps the numbers and copies untouched streams byte for byte). Like
 * the delete stage it runs before any stage that may renumber objects. Moves that
 * match nothing are skipped and reported; with nothing moved the input bytes return.
 */
export async function applyAnnotMoves(
  bytes: Uint8Array,
  moves: AnnotMoveInput[],
): Promise<AnnotMovesOutcome> {
  const failures: AnnotMoveFailure[] = []
  const fail = (moveIndex: number, reason: string) => {
    const move = moves[moveIndex]!
    failures.push({ moveIndex, pageIndex: move.pageIndex, objNum: move.objNum, reason })
  }
  const pending: { moveIndex: number; move: AnnotMoveInput }[] = []
  moves.forEach((move, moveIndex) => {
    if (!Number.isFinite(move.dx) || !Number.isFinite(move.dy)) fail(moveIndex, 'invalid-shift')
    else if (move.dx !== 0 || move.dy !== 0) pending.push({ moveIndex, move })
  })
  const done = (out: Uint8Array): AnnotMovesOutcome => ({
    bytes: out,
    failures: failures.sort((a, b) => a.moveIndex - b.moveIndex),
  })
  if (pending.length === 0) return done(bytes)

  const resolved = await resolveMoves(bytes, pending, fail)
  if (resolved.length === 0) return done(bytes)

  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const pages = doc.getPages()
  let moved = 0
  for (const { moveIndex, move, objNum } of resolved) {
    const annots = pages[move.pageIndex] && annotsOf(pages[move.pageIndex]!)
    let dict: PDFDict | undefined
    for (let i = 0; annots && i < annots.size(); i++) {
      const ref = annots.get(i)
      if (ref instanceof PDFRef && ref.objectNumber === objNum) {
        const found = annots.lookup(i)
        if (found instanceof PDFDict) dict = found
        break
      }
    }
    const subtype = dict?.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
    if (!dict || subtype !== SUBTYPE_NAME[move.subtype]) {
      fail(moveIndex, 'not-found')
      continue
    }
    shiftAnnot(doc.context, dict, move.dx, move.dy)
    moved++
  }
  if (moved === 0) return done(bytes)
  return done(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
}
