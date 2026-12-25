/**
 * New-format Ink annotations of the ink tools (spec S13 "pen writing", "hand
 * highlighter", "groups", key table, fingerprint, re-reading; S12 "verdict").
 *
 * `addInkAnnot` writes one Ink annotation (one or more paths) with `/GenOfficeInk`;
 * `readInkAnnots` reads a page's Ink annotations back into the shape the ink tools
 * edit. Only pdf-lib and shared TS: the same code runs in the PC main process and
 * in the mobile engine worker (node shims), with no WebAssembly — the fountain
 * pen's outline comes ready-made in the request.
 *
 * Old-style ink (no `tool`) is still written by save-pdf.ts's `addDrawing`; the
 * save stage routes only drawings with a `tool` here, so requests without the new
 * fields keep their bytes (spec S16 1).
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
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'
import { GENOFFICE_INK_KEYS, INK_TOOL_NAMES, type DrawingInput, type InkTool } from '../shared/ipc'
import { inkFingerprint, roundInkCoord } from '../shared/ink-fingerprint'
import {
  annotsOf,
  appendAnnot,
  pdfDateString,
  pdfTextOf,
  setRewriteText,
  setVisualSignatureMetadata,
  stringAsRead,
} from './annot-write'
import { markSignature } from './signature-mark'

/** The ink member of the drawing union. */
export type InkDrawingInput = Extract<DrawingInput, { kind: 'ink' }>

/** Constant opacity of the hand highlighter (/CA and the appearance's GS0); adjustable (spec S19). */
export const HAND_HIGHLIGHTER_OPACITY = 0.4

/** Version written as `/GenOfficeInk /V`. */
const GENOFFICE_INK_VERSION = 1

/** Room left around the drawn shape inside /Rect, in points. */
const RECT_MARGIN = 1

/** Bezier handle length of a quarter circle, as a fraction of the radius. */
const CIRCLE_KAPPA = 0.5522847498

export interface InkWriteOptions {
  /** /T of a new drawing: the request's annotationAuthor, or 'GenOffice'. */
  author: string
  /** Save time for /M on a rewrite (epoch ms); defaults to now. */
  nowMs?: number
}

const fmt = (value: number): string => String(roundInkCoord(value))

/** One path ready to write, with the request entries that belong to it. */
interface PreparedPath {
  /** Rounded centre line; a one-point path holds that point twice. */
  points: number[]
  widths?: number[]
  outline?: number[]
}

const finiteNumbers = (values: unknown): values is number[] =>
  Array.isArray(values) && values.every((v) => typeof v === 'number' && Number.isFinite(v))

/**
 * The paths worth writing, rounded like /InkList. A path of one point given once
 * becomes the same point twice (spec S13); odd, empty or non-finite paths are
 * dropped together with their widths and outline.
 */
function preparePaths(d: InkDrawingInput): PreparedPath[] {
  const out: PreparedPath[] = []
  d.paths.forEach((path, index) => {
    if (!finiteNumbers(path) || path.length < 2 || path.length % 2 !== 0) return
    const points = (path.length === 2 ? [path[0]!, path[1]!, path[0]!, path[1]!] : path).map(
      roundInkCoord,
    )
    const rawWidths = d.widths?.[index]
    let widths: number[] | undefined
    if (finiteNumbers(rawWidths)) {
      if (rawWidths.length === points.length / 2) widths = rawWidths.map(roundInkCoord)
      else if (path.length === 2 && rawWidths.length === 1) {
        widths = [roundInkCoord(rawWidths[0]!), roundInkCoord(rawWidths[0]!)]
      }
    }
    const rawOutline = d.outlines?.[index]
    const outline =
      finiteNumbers(rawOutline) && rawOutline.length >= 6 && rawOutline.length % 2 === 0
        ? rawOutline
        : undefined
    out.push({ points, widths, outline })
  })
  return out
}

/**
 * Whether `addInkAnnot` would write anything for this drawing (at least one usable
 * path); the save checks a rewrite's ink before deleting the old annotation.
 */
export function inkDrawingWritable(d: InkDrawingInput): boolean {
  return Array.isArray(d.paths) && preparePaths(d).length > 0
}

/** True when every point of the path is the same point (a dot). */
function isDot(points: readonly number[]): boolean {
  for (let i = 2; i < points.length; i += 2) {
    if (points[i] !== points[0] || points[i + 1] !== points[1]) return false
  }
  return true
}

/** A closed circle path of radius r (counter-clockwise, so dots unite under nonzero). */
function circleOps(cx: number, cy: number, r: number): string {
  const k = r * CIRCLE_KAPPA
  return [
    `${fmt(cx + r)} ${fmt(cy)} m`,
    `${fmt(cx + r)} ${fmt(cy + k)} ${fmt(cx + k)} ${fmt(cy + r)} ${fmt(cx)} ${fmt(cy + r)} c`,
    `${fmt(cx - k)} ${fmt(cy + r)} ${fmt(cx - r)} ${fmt(cy + k)} ${fmt(cx - r)} ${fmt(cy)} c`,
    `${fmt(cx - r)} ${fmt(cy - k)} ${fmt(cx - k)} ${fmt(cy - r)} ${fmt(cx)} ${fmt(cy - r)} c`,
    `${fmt(cx + k)} ${fmt(cy - r)} ${fmt(cx + r)} ${fmt(cy - k)} ${fmt(cx + r)} ${fmt(cy)} c`,
    'h',
  ].join('\n')
}

/** Running bounding box of everything the appearance paints. */
class Bounds {
  x1 = Infinity
  y1 = Infinity
  x2 = -Infinity
  y2 = -Infinity

  add(x: number, y: number, pad = 0): void {
    this.x1 = Math.min(this.x1, x - pad)
    this.y1 = Math.min(this.y1, y - pad)
    this.x2 = Math.max(this.x2, x + pad)
    this.y2 = Math.max(this.y2, y + pad)
  }

  /** Rounded outward to two decimals, with a margin. */
  rect(): [number, number, number, number] {
    const down = (v: number) => roundInkCoord(Math.floor(v * 100) / 100)
    const up = (v: number) => roundInkCoord(Math.ceil(v * 100) / 100)
    return [
      down(this.x1 - RECT_MARGIN),
      down(this.y1 - RECT_MARGIN),
      up(this.x2 + RECT_MARGIN),
      up(this.y2 + RECT_MARGIN),
    ]
  }
}

/**
 * The appearance content: the fountain pen fills each path's outline (nonzero), the
 * ballpoint and highlighter stroke the centre lines with round caps and joins, and a
 * one-point path without an outline is a filled dot as wide as the stroke.
 */
function appearanceOps(
  tool: InkTool,
  paths: readonly PreparedPath[],
  color: readonly [number, number, number],
  width: number,
  bounds: Bounds,
): string {
  const [r, g, b] = color
  const half = width / 2
  const lines: PreparedPath[] = []
  const dots: PreparedPath[] = []
  const fills: number[][] = []
  for (const path of paths) {
    if (tool === 'fountain' && path.outline) fills.push(path.outline)
    else if (isDot(path.points)) dots.push(path)
    else lines.push(path)
  }

  const ops: string[] = []
  if (tool === 'highlighter') ops.push('/GS0 gs')
  if (lines.length > 0) {
    ops.push(`${fmt(width)} w 1 J 1 j ${r} ${g} ${b} RG`)
    // Each path is stroked on its own: a translucent stroke stays even where it crosses
    // itself and darkens where another stroke crosses it, as on screen
    for (const { points: p } of lines) {
      ops.push(`${fmt(p[0]!)} ${fmt(p[1]!)} m`)
      for (let i = 2; i < p.length; i += 2) ops.push(`${fmt(p[i]!)} ${fmt(p[i + 1]!)} l`)
      for (let i = 0; i < p.length; i += 2) bounds.add(p[i]!, p[i + 1]!, half)
      ops.push('S')
    }
  }
  if (fills.length > 0 || dots.length > 0) ops.push(`${r} ${g} ${b} rg`)
  for (const outline of fills) {
    ops.push(`${fmt(outline[0]!)} ${fmt(outline[1]!)} m`)
    for (let i = 2; i < outline.length; i += 2)
      ops.push(`${fmt(outline[i]!)} ${fmt(outline[i + 1]!)} l`)
    ops.push('h f')
    for (let i = 0; i < outline.length; i += 2) bounds.add(outline[i]!, outline[i + 1]!)
  }
  if (dots.length > 0) {
    for (const dot of dots) {
      const [x, y] = dot.points
      ops.push(circleOps(x!, y!, half))
      if (tool === 'highlighter') ops.push('f')
      bounds.add(x!, y!, half)
    }
    if (tool !== 'highlighter') ops.push('f')
  }
  return ops.join('\n')
}

/**
 * Writes one new-format Ink annotation on the page: every path of `d` (one stroke
 * or a group) as one /InkList entry, rounded the way the fingerprint reads it.
 *
 * - /GenOfficeInk << /V 1 /Tool … /W [[…]…] /FP (…) >>; /W only for the fountain
 *   pen and only when every path has one width per point.
 * - The hand highlighter adds /IT /InkHighlight, /CA and a multiply-blended GS0.
 * - Author and time: a new drawing gets /T `author` and no dates (save-pdf.ts's
 *   ink rule); a rewrite (`replaces`) copies `authorRaw` / `creationDateRaw` as
 *   given, writes neither when absent, and stamps /M with the save time.
 * - `signature` adds /GenOfficeSignature true; `formFieldName` binds the ink to a
 *   signature field as save-pdf.ts does.
 *
 * `d.tool` absent is written as the ballpoint; callers send tool-less ink to the
 * old writer instead. Returns the new annotation, or null when no path was usable.
 */
export function addInkAnnot(
  pdfDoc: PDFDocument,
  page: PDFPage,
  d: InkDrawingInput,
  options: InkWriteOptions,
): PDFRef | null {
  const paths = preparePaths(d)
  if (paths.length === 0) return null
  const tool: InkTool = d.tool ?? 'ballpoint'
  const { context } = pdfDoc
  const bounds = new Bounds()
  const content = appearanceOps(tool, paths, d.color, d.width, bounds)
  const rect = bounds.rect()
  const inkList = paths.map((p) => p.points)

  const ap = context.stream(content, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: rect,
    ...(tool === 'highlighter'
      ? {
          Resources: {
            ExtGState: {
              GS0: {
                BM: 'Multiply',
                CA: HAND_HIGHLIGHTER_OPACITY,
                ca: HAND_HIGHLIGHTER_OPACITY,
              },
            },
          },
        }
      : {}),
  })

  const annot = context.obj({
    Type: 'Annot',
    Subtype: 'Ink',
    Rect: rect,
    C: d.color,
    F: 4,
    P: page.ref,
    BS: { W: roundInkCoord(d.width) },
    AP: { N: context.register(ap) },
    InkList: inkList,
  })
  if (tool === 'highlighter') {
    annot.set(PDFName.of('IT'), PDFName.of('InkHighlight'))
    annot.set(PDFName.of('CA'), PDFNumber.of(HAND_HIGHLIGHTER_OPACITY))
  }

  if (d.replaces !== undefined) {
    if (d.authorRaw !== undefined) annot.set(PDFName.of('T'), PDFHexString.fromText(d.authorRaw))
    if (d.creationDateRaw !== undefined) {
      annot.set(PDFName.of('CreationDate'), stringAsRead(d.creationDateRaw))
    }
    annot.set(PDFName.of('M'), PDFString.of(pdfDateString(options.nowMs ?? Date.now())))
    setRewriteText(annot, d)
  } else {
    annot.set(PDFName.of('T'), PDFHexString.fromText(options.author))
  }

  const genInk = context.obj({ V: GENOFFICE_INK_VERSION, Tool: INK_TOOL_NAMES[tool] })
  if (tool === 'fountain' && paths.every((p) => p.widths)) {
    genInk.set(PDFName.of('W'), context.obj(paths.map((p) => p.widths!)))
  }
  genInk.set(PDFName.of('FP'), PDFString.of(inkFingerprint(inkList)))
  annot.set(PDFName.of(GENOFFICE_INK_KEYS.ink), genInk)

  if (d.signature) markSignature(annot)
  setVisualSignatureMetadata(annot, d.formFieldName)

  const ref = context.register(annot)
  appendAnnot(pdfDoc, page, ref)
  return ref
}

/** One saved Ink annotation as the ink tools edit it. */
export interface SavedInkAnnot {
  /** Object number of the annotation (what deleting and moving match on). */
  objNum: number
  /** /InkList as stored. */
  paths: number[][]
  /** /C as RGB (gray and CMYK converted); black when absent. */
  color: [number, number, number]
  /** Base width: /BS /W, else /Border's width, else 1. */
  width: number
  /** /GenOfficeInk /Tool when the fingerprint matches; otherwise 'ballpoint'. */
  tool: InkTool
  /** Per-point widths, only when the fingerprint matches and /W fits /InkList. */
  widths?: number[][]
  /** This app's handwriting: /GenOfficeInk with a matching fingerprint (spec S12). */
  ours: boolean
  /** /GenOfficeSignature true, or bound to a signature field (/GenOfficeFormField). */
  signature: boolean
  /** Another annotation on the page answers this one (/IRT). */
  hasReplies: boolean
  /** /T text, if any. */
  authorRaw?: string
  /** /CreationDate string as stored, if any. */
  creationDateRaw?: string
  /** /Rect as stored. */
  rect: [number, number, number, number]
  /** /IT /InkHighlight. */
  inkHighlight: boolean
}

function numberOf(pdfDoc: PDFDocument, value: PDFObject | undefined): number | undefined {
  const resolved = value instanceof PDFRef ? pdfDoc.context.lookup(value) : value
  return resolved instanceof PDFNumber ? resolved.asNumber() : undefined
}

function arrayOf(pdfDoc: PDFDocument, value: PDFObject | undefined): PDFArray | undefined {
  const resolved = value instanceof PDFRef ? pdfDoc.context.lookup(value) : value
  return resolved instanceof PDFArray ? resolved : undefined
}

function dictOf(pdfDoc: PDFDocument, value: PDFObject | undefined): PDFDict | undefined {
  const resolved = value instanceof PDFRef ? pdfDoc.context.lookup(value) : value
  return resolved instanceof PDFDict ? resolved : undefined
}

/** A numeric array, or undefined when any entry is not a number. */
function numbersOf(pdfDoc: PDFDocument, value: PDFObject | undefined): number[] | undefined {
  const array = arrayOf(pdfDoc, value)
  if (!array) return undefined
  const out: number[] = []
  for (const entry of array.asArray()) {
    const n = numberOf(pdfDoc, entry)
    if (n === undefined) return undefined
    out.push(n)
  }
  return out
}

function textOf(pdfDoc: PDFDocument, value: PDFObject | undefined): string | undefined {
  return pdfTextOf(value instanceof PDFRef ? pdfDoc.context.lookup(value) : value)
}

function colorOf(components: number[] | undefined): [number, number, number] {
  if (components?.length === 3) return [components[0]!, components[1]!, components[2]!]
  if (components?.length === 1) return [components[0]!, components[0]!, components[0]!]
  if (components?.length === 4) {
    const [c, m, y, k] = components as [number, number, number, number]
    return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
  }
  return [0, 0, 0]
}

function widthOf(pdfDoc: PDFDocument, annot: PDFDict): number {
  const bs = dictOf(pdfDoc, annot.get(PDFName.of('BS')))
  const bsWidth = bs ? numberOf(pdfDoc, bs.get(PDFName.of('W'))) : undefined
  if (bsWidth !== undefined) return bsWidth
  const border = numbersOf(pdfDoc, annot.get(PDFName.of('Border')))
  if (border && border.length >= 3) return border[2]!
  return 1
}

const TOOL_BY_NAME: Readonly<Record<string, InkTool>> = Object.fromEntries(
  (Object.entries(INK_TOOL_NAMES) as [InkTool, string][]).map(([tool, name]) => [name, tool]),
)

/**
 * The Ink annotations of one page, in /Annots order. Annotations stored directly in
 * /Annots (no object number) are skipped: nothing can delete or move them by
 * number. Replies are looked for on the same page, where viewers keep them.
 */
export function readInkAnnots(pdfDoc: PDFDocument, pageIndex: number): SavedInkAnnot[] {
  const pages = pdfDoc.getPages()
  const page = pages[pageIndex]
  if (!page) return []
  const annots = annotsOf(page)
  if (!annots) return []

  const entries: { ref: PDFRef | undefined; dict: PDFDict }[] = []
  for (const entry of annots.asArray()) {
    const dict = dictOf(pdfDoc, entry)
    if (dict) entries.push({ ref: entry instanceof PDFRef ? entry : undefined, dict })
  }
  const repliedTo = new Set<number>()
  for (const { dict } of entries) {
    const irt = dict.get(PDFName.of('IRT'))
    if (irt instanceof PDFRef) repliedTo.add(irt.objectNumber)
  }

  const out: SavedInkAnnot[] = []
  for (const { ref, dict } of entries) {
    if (!ref || dict.get(PDFName.of('Subtype')) !== PDFName.of('Ink')) continue
    const inkList = arrayOf(pdfDoc, dict.get(PDFName.of('InkList')))
    const rect = numbersOf(pdfDoc, dict.get(PDFName.of('Rect')))
    if (!inkList || !rect || rect.length !== 4) continue
    const paths: number[][] = []
    let pathsValid = true
    for (const entry of inkList.asArray()) {
      const path = numbersOf(pdfDoc, entry)
      if (!path) {
        pathsValid = false
        break
      }
      paths.push(path)
    }
    if (!pathsValid) continue

    const width = widthOf(pdfDoc, dict)
    const genInk = dictOf(pdfDoc, dict.get(PDFName.of(GENOFFICE_INK_KEYS.ink)))
    const fp = genInk ? textOf(pdfDoc, genInk.get(PDFName.of('FP'))) : undefined
    const ours = fp !== undefined && fp === inkFingerprint(paths)
    let tool: InkTool = 'ballpoint'
    let widths: number[][] | undefined
    if (ours && genInk) {
      const toolName = genInk.get(PDFName.of('Tool'))
      if (toolName instanceof PDFName) tool = TOOL_BY_NAME[toolName.decodeText()] ?? 'ballpoint'
      const w = arrayOf(pdfDoc, genInk.get(PDFName.of('W')))
      if (w && w.size() === paths.length) {
        const rows = w.asArray().map((row) => numbersOf(pdfDoc, row))
        if (rows.every((row, i) => row !== undefined && row.length === paths[i]!.length / 2)) {
          widths = rows as number[][]
        }
      }
    }

    const signatureMark = dict.get(PDFName.of(GENOFFICE_INK_KEYS.signature))
    const signature =
      (signatureMark instanceof PDFBool && signatureMark.asBoolean()) ||
      dict.get(PDFName.of('GenOfficeFormField')) !== undefined

    const read: SavedInkAnnot = {
      objNum: ref.objectNumber,
      paths,
      color: colorOf(numbersOf(pdfDoc, dict.get(PDFName.of('C')))),
      width,
      tool,
      ours,
      signature,
      hasReplies: repliedTo.has(ref.objectNumber),
      rect: [rect[0]!, rect[1]!, rect[2]!, rect[3]!],
      inkHighlight: dict.get(PDFName.of('IT')) === PDFName.of('InkHighlight'),
    }
    if (widths) read.widths = widths
    const author = textOf(pdfDoc, dict.get(PDFName.of('T')))
    if (author !== undefined) read.authorRaw = author
    const created = textOf(pdfDoc, dict.get(PDFName.of('CreationDate')))
    if (created !== undefined) read.creationDateRaw = created
    out.push(read)
  }
  return out
}
