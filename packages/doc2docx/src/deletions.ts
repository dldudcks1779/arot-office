/**
 * Text that tracked changes mark as deleted (sprmCFRMarkDel).
 *
 * Word keeps deleted text in the document until the change is accepted, and
 * hides it in its final view. The converted copy carries no revision marks, so
 * the deleted text must stay out of it: otherwise a struck contract clause
 * comes back as ordinary text.
 *
 * The characters are overwritten with NUL in a copy of the WordDocument
 * stream. Every story (body, headers, notes, comments, text boxes) decodes its
 * text from that stream and the control-mark mapper drops NUL, so nothing can
 * read them, and every CP keeps its meaning for the tables keyed by position.
 */
import type { PieceTable } from './clx'
import { isLegacyDocError } from './errors'
import type { FibInfo } from './fib'
import { readChpxFkp, readPapxFkp } from './fkp'
import { parsePlcBte } from './plcf'
import { sectionMarkCps } from './sections'
import { iterateSprmsLenient } from './sprm'
import { decodeWordDocumentRange } from './text'

/** what a deleted character reads as */
export const DELETED_CHAR = '\u0000'

const SPRM_CF_RMARK_DEL = 0x0800
const SPRM_P_F_IN_TABLE = 0x2416
const SPRM_P_F_TTP = 0x2417
const SPRM_P_F_INNER_TABLE_CELL = 0x244b
const SPRM_P_F_INNER_TTP = 0x244c
const SPRM_P_ITAP = 0x6649
const SPRM_P_DTAP = 0x664a
const SPRM_P_HUGE_PAPX = 0x6645

const FIELD_BEGIN = '\u0013'
const FIELD_SEPARATOR = '\u0014'
const FIELD_END = '\u0015'
const CELL_MARK = '\u0007'

export interface DeletionsSource {
  fib: FibInfo
  pieces: PieceTable
  wordDocument: Uint8Array
  table: Uint8Array
}

export interface DeletionsResult {
  /** the stream to read text from: the input itself when nothing is deleted */
  wordDocument: Uint8Array
  /** characters left out */
  deletedCharacters: number
  /**
   * paragraph start CP -> start CP of the paragraph it now belongs to, where the
   * mark between them is deleted. The joined paragraph keeps the properties of
   * its last part, whose mark survives.
   */
  mergedStarts: Map<number, number>
}

/** the deletion flag a grpprl ends up with; undefined when it does not say */
export function deletionFlagOf(grpprl: Uint8Array): boolean | undefined {
  let flag: boolean | undefined
  for (const sprm of iterateSprmsLenient(grpprl).sprms)
    if (sprm.opcode === SPRM_CF_RMARK_DEL && sprm.operand.length > 0)
      flag = (sprm.operand[0]! & 1) === 1
  return flag
}

/** mark the CPs whose bytes lie in an FC range */
function markFcRange(
  mask: Uint8Array,
  pieces: PieceTable,
  fcStart: number,
  fcEnd: number,
): boolean {
  let any = false
  for (const piece of pieces.pieces) {
    const width = piece.compressed ? 1 : 2
    const start = Math.max(fcStart, piece.fc)
    const end = Math.min(fcEnd, piece.fc + (piece.cpEnd - piece.cpStart) * width)
    if (end <= start) continue
    mask.fill(
      1,
      piece.cpStart + Math.floor((start - piece.fc) / width),
      piece.cpStart + Math.ceil((end - piece.fc) / width),
    )
    any = true
  }
  return any
}

/** one flag per CP, or undefined when the document has no deleted text */
function deletedCps(source: DeletionsSource): Uint8Array | undefined {
  const { fib, pieces, wordDocument, table } = source
  const mask = new Uint8Array(pieces.cps.at(-1) ?? 0)
  let any = false
  // a broken formatting table fails the formatting read with its own error; the
  // text-only read has never needed one, so here it just marks nothing
  const tolerant = <T>(read: () => T): T | undefined => {
    try {
      return read()
    } catch (error) {
      if (isLegacyDocError(error)) return undefined
      throw error
    }
  }
  const pages = tolerant(() => parsePlcBte(table, fib.fcPlcfbteChpx, fib.lcbPlcfbteChpx).pages)
  for (const page of pages ?? [])
    for (const run of tolerant(() => readChpxFkp(wordDocument, page)) ?? [])
      if (run.fcEnd > run.fcStart && deletionFlagOf(run.grpprl))
        any = markFcRange(mask, pieces, run.fcStart, run.fcEnd) || any
  // a piece's own modifier (fast-saved files) is applied after its CHPX
  for (const piece of pieces.pieces) {
    if (piece.deleted === undefined) continue
    mask.fill(piece.deleted ? 1 : 0, piece.cpStart, piece.cpEnd)
    any = any || piece.deleted
  }
  return any && mask.includes(1) ? mask : undefined
}

interface ParagraphKind {
  inTable: boolean
  rowEnd: boolean
  /** nested table parts and property blocks kept elsewhere: their marks are left alone */
  fixed: boolean
}

function paragraphKinds(source: DeletionsSource): Map<number, ParagraphKind> {
  const { fib, pieces, wordDocument, table } = source
  const kinds = new Map<number, ParagraphKind>()
  try {
    for (const page of parsePlcBte(table, fib.fcPlcfbtePapx, fib.lcbPlcfbtePapx).pages)
      for (const entry of readPapxFkp(wordDocument, page)) {
        const kind: ParagraphKind = { inTable: false, rowEnd: false, fixed: false }
        for (const { opcode, operand } of iterateSprmsLenient(entry.grpprl).sprms) {
          const value = operand[0] ?? 0
          if (opcode === SPRM_P_F_IN_TABLE) kind.inTable = value !== 0
          else if (opcode === SPRM_P_F_TTP) kind.rowEnd = value !== 0
          else if (opcode === SPRM_P_F_INNER_TABLE_CELL || opcode === SPRM_P_F_INNER_TTP)
            kind.fixed ||= value !== 0
          else if (opcode === SPRM_P_ITAP) kind.fixed ||= value > 1
          else if (opcode === SPRM_P_DTAP) kind.fixed ||= value !== 0
          else if (opcode === SPRM_P_HUGE_PAPX) kind.fixed = true
        }
        for (const piece of pieces.pieces) {
          const width = piece.compressed ? 1 : 2
          const delta = entry.fcStart - piece.fc
          if (delta < 0 || delta >= (piece.cpEnd - piece.cpStart) * width) continue
          kinds.set(piece.cpStart + Math.floor(delta / width), kind)
        }
      }
  } catch (error) {
    if (!isLegacyDocError(error)) throw error
  }
  return kinds
}

/** a field's marks go only together: half a field would swallow the text after it */
function keepBrokenFields(text: string, mask: Uint8Array): void {
  const open: number[][] = []
  for (let cp = 0; cp < text.length; cp++) {
    const char = text[cp]
    if (char === FIELD_BEGIN) open.push([cp])
    else if (char === FIELD_SEPARATOR) open.at(-1)?.push(cp)
    else if (char === FIELD_END) {
      const marks = open.pop()
      if (!marks) {
        mask[cp] = 0
        continue
      }
      marks.push(cp)
      if (!marks.every((at) => mask[at] === 1)) for (const at of marks) mask[at] = 0
    }
  }
  for (const marks of open) for (const at of marks) mask[at] = 0
}

/**
 * Decide which structural marks go with the deleted text. A paragraph mark is
 * dropped where its paragraph can join the next one, a table row when its row
 * end and all its text are deleted; section, cell and story-ending marks stay.
 */
function resolveMarks(
  source: DeletionsSource,
  text: string,
  mask: Uint8Array,
): Map<number, number> {
  const bodyEnd = source.fib.ccpText
  const sectionEnds = new Set(sectionMarkCps(source.fib, source.table).map((cp) => cp - 1))
  const kinds = paragraphKinds(source)
  const merged = new Map<number, number>()
  // outside the body every paragraph, cell and story boundary keeps its mark
  for (let cp = bodyEnd; cp < text.length; cp++)
    if (text[cp] === '\r' || text[cp] === CELL_MARK) mask[cp] = 0

  let start = 0
  /** where the paragraph (or the deleted block before it) begins */
  let joined = 0
  let rowStart: number | undefined
  let rowJoined = 0
  let rowMarks: number[] = []
  let rowText = false
  for (let cp = 0; cp < bodyEnd; cp++) {
    const char = text[cp]
    const sectionEnd = char === '\u000c' && sectionEnds.has(cp)
    if (char !== '\r' && char !== CELL_MARK && !sectionEnd) {
      if (mask[cp] === 0) rowText = true
      continue
    }
    const kind = kinds.get(start)
    const next = kinds.get(cp + 1)
    const last = cp === bodyEnd - 1
    if (kind?.inTable && rowStart === undefined) {
      rowStart = start
      rowJoined = joined
      rowMarks = []
      rowText = false
      for (let at = start; at < cp; at++) if (mask[at] === 0) rowText = true
    }
    let dropped = false
    if (char === '\r')
      dropped =
        mask[cp] === 1 &&
        !last &&
        kind !== undefined &&
        next !== undefined &&
        !kind.fixed &&
        !next.fixed &&
        kind.inTable === next.inTable
    if (char === CELL_MARK && kind?.rowEnd && rowStart !== undefined) {
      if (mask[cp] === 1 && !rowText && !last) {
        for (const from of [...merged.keys()]) if (from > rowStart) merged.set(from, rowJoined)
        for (const at of rowMarks) {
          mask[at] = 1
          merged.set(at + 1, rowJoined)
        }
        joined = rowJoined
        dropped = true
      }
      rowStart = undefined
    } else if (rowStart !== undefined && !dropped) rowMarks.push(cp)
    if (!kind?.inTable) rowStart = undefined
    mask[cp] = dropped ? 1 : 0
    start = cp + 1
    if (dropped) merged.set(start, joined)
    else joined = start
  }
  return merged
}

/** Leave the text that tracked changes delete out of the WordDocument stream. */
export function blankDeletedText(source: DeletionsSource): DeletionsResult {
  const mask = deletedCps(source)
  const untouched = {
    wordDocument: source.wordDocument,
    deletedCharacters: 0,
    mergedStarts: new Map<number, number>(),
  }
  if (!mask) return untouched
  const text = decodeWordDocumentRange(source.wordDocument, source.pieces, 0, mask.length)
  keepBrokenFields(text, mask)
  const mergedStarts = resolveMarks(source, text, mask)
  const wordDocument = source.wordDocument.slice()
  let deletedCharacters = 0
  for (const piece of source.pieces.pieces) {
    const width = piece.compressed ? 1 : 2
    for (let cp = piece.cpStart; cp < piece.cpEnd; cp++) {
      if (mask[cp] !== 1) continue
      const at = piece.fc + (cp - piece.cpStart) * width
      wordDocument.fill(0, at, at + width)
      deletedCharacters++
    }
  }
  return { wordDocument, deletedCharacters, mergedStarts }
}

/** true when the character at a CP was left out (its note, comment or drawing goes with it) */
export function isDeletedAt(
  source: { wordDocument: Uint8Array; pieces: PieceTable },
  cp: number,
): boolean {
  if (cp < 0 || cp >= (source.pieces.cps.at(-1) ?? 0)) return false
  return decodeWordDocumentRange(source.wordDocument, source.pieces, cp, cp + 1) === DELETED_CHAR
}
