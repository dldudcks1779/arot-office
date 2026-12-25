// Fixture builders for the saved-annotation edit tests (annot-delete-rewrite,
// annot-move): annotations written straight with pdf-lib, so each test controls
// the exact dictionary, appearance stream and reply chain another app may leave.
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import { inkFingerprint } from '../src/shared/ink-fingerprint'

export interface AnnotSpec {
  subtype: 'Ink' | 'Square' | 'Circle' | 'Line' | 'Polygon' | 'PolyLine' | 'FreeText' | 'Text'
  rect: [number, number, number, number]
  inkList?: number[][]
  line?: [number, number, number, number]
  vertices?: number[]
  contents?: string
  /** /T as a literal string */
  author?: string
  creationDate?: string
  nm?: string
  /** Index (in the spec list) of the annotation this one replies to (/IRT) */
  replyTo?: number
  /** Appearance stream /N: content text, /BBox and optional /Matrix */
  ap?: { content: string; bbox: number[]; matrix?: number[] }
  /** /GenOfficeInk with a fingerprint of `inkList` (or `fp` when given, e.g. a stale one) */
  genOfficeInk?: {
    tool: 'Fountain' | 'Ballpoint' | 'Highlighter'
    fp?: string
    widths?: number[][]
  }
  /** Give the annotation a /Popup child */
  popup?: boolean
}

export interface BuiltPdf {
  bytes: Uint8Array
  /** Object number of each spec's annotation */
  objNums: number[]
}

/** A one-page PDF (612×792) whose /Annots holds the specs in order. */
export async function buildAnnotPdf(specs: AnnotSpec[]): Promise<BuiltPdf> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const refs: PDFRef[] = []
  const annotRefs: PDFRef[] = []
  for (const spec of specs) {
    const annot = doc.context.obj({
      Type: 'Annot',
      Subtype: spec.subtype,
      Rect: spec.rect,
      F: 4,
      P: page.ref,
      C: [0.1, 0.2, 0.3],
      BS: { W: 2 },
    })
    if (spec.inkList) annot.set(PDFName.of('InkList'), doc.context.obj(spec.inkList))
    if (spec.line) annot.set(PDFName.of('L'), doc.context.obj(spec.line))
    if (spec.vertices) annot.set(PDFName.of('Vertices'), doc.context.obj(spec.vertices))
    if (spec.contents !== undefined) {
      annot.set(PDFName.of('Contents'), PDFHexString.fromText(spec.contents))
    }
    if (spec.author !== undefined) annot.set(PDFName.of('T'), PDFString.of(spec.author))
    if (spec.creationDate !== undefined) {
      annot.set(PDFName.of('CreationDate'), PDFString.of(spec.creationDate))
    }
    if (spec.nm !== undefined) annot.set(PDFName.of('NM'), PDFString.of(spec.nm))
    if (spec.replyTo !== undefined) {
      annot.set(PDFName.of('IRT'), refs[spec.replyTo]!)
      annot.set(PDFName.of('RT'), PDFName.of('R'))
    }
    if (spec.ap) {
      const stream = doc.context.stream(spec.ap.content, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: spec.ap.bbox,
        ...(spec.ap.matrix ? { Matrix: spec.ap.matrix } : {}),
      })
      annot.set(PDFName.of('AP'), doc.context.obj({ N: doc.context.register(stream) }))
    }
    if (spec.genOfficeInk) {
      const g = doc.context.obj({ V: 1, Tool: spec.genOfficeInk.tool })
      if (spec.genOfficeInk.widths)
        g.set(PDFName.of('W'), doc.context.obj(spec.genOfficeInk.widths))
      g.set(
        PDFName.of('FP'),
        PDFString.of(spec.genOfficeInk.fp ?? inkFingerprint(spec.inkList ?? [])),
      )
      annot.set(PDFName.of('GenOfficeInk'), g)
    }
    const ref = doc.context.register(annot)
    refs.push(ref)
    annotRefs.push(ref)
    if (spec.popup) {
      const popup = doc.context.obj({
        Type: 'Annot',
        Subtype: 'Popup',
        Rect: [400, 600, 560, 700],
        Parent: ref,
        Open: false,
      })
      const popupRef = doc.context.register(popup)
      annot.set(PDFName.of('Popup'), popupRef)
      annotRefs.push(popupRef)
    }
  }
  page.node.set(PDFName.of('Annots'), doc.context.obj(annotRefs))
  return {
    bytes: await doc.save({ useObjectStreams: false }),
    objNums: refs.map((r) => r.objectNumber),
  }
}

export interface ReadAnnot {
  objNum: number
  subtype: string
  dict: PDFDict
}

/** Every annotation of page 0 in /Annots order, with its object number. */
export async function readAnnots(bytes: Uint8Array): Promise<ReadAnnot[]> {
  const doc = await PDFDocument.load(bytes)
  const annots = doc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  if (!annots) return []
  return Array.from({ length: annots.size() }, (_, i) => {
    const ref = annots.get(i) as PDFRef
    const dict = annots.lookup(i, PDFDict)
    return {
      objNum: ref.objectNumber,
      subtype: dict.lookup(PDFName.of('Subtype'), PDFName).decodeText(),
      dict,
    }
  })
}

export const numbers = (dict: PDFDict, key: string): number[] => {
  const arr = dict.lookup(PDFName.of(key), PDFArray)
  return Array.from({ length: arr.size() }, (_, i) => arr.lookup(i, PDFNumber).asNumber())
}

export const inkListOf = (dict: PDFDict): number[][] => {
  const arr = dict.lookup(PDFName.of('InkList'), PDFArray)
  return Array.from({ length: arr.size() }, (_, i) => {
    const path = arr.lookup(i, PDFArray)
    return Array.from({ length: path.size() }, (_, j) => path.lookup(j, PDFNumber).asNumber())
  })
}

export const stringOf = (dict: PDFDict, key: string): string | undefined => {
  const v = dict.lookup(PDFName.of(key))
  return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined
}

/** The /AP /N stream of an annotation: its raw (encoded) bytes and its dictionary text. */
export function appearanceOf(dict: PDFDict): { bytes: Uint8Array; dict: string } {
  const ap = dict.lookup(PDFName.of('AP'), PDFDict)
  const n = ap.lookup(PDFName.of('N'))
  if (!(n instanceof PDFRawStream)) throw new Error('no raw /AP /N stream')
  return { bytes: n.contents, dict: n.dict.toString() }
}

export const fpOf = (dict: PDFDict): string | undefined => {
  const g = dict.lookup(PDFName.of('GenOfficeInk'))
  return g instanceof PDFDict ? stringOf(g, 'FP') : undefined
}
