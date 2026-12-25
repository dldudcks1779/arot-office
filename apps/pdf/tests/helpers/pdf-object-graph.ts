/**
 * Structure comparison for PDF bytes: a canonical text of the object graph
 * reachable from the trailer's /Root and /Info. Object numbers and dictionary
 * key order do not matter; a shared object prints once and is referenced by its
 * visit order after that. Stream data compares as the stored (encoded) bytes.
 *
 * Used where a byte comparison is too strict on purpose, such as the one
 * permitted change of spec S13 "signature mark": the graph with that one key
 * left out must equal the graph before.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObject,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from 'pdf-lib'

export interface PdfGraphOptions {
  /** Dictionary keys (without the slash) left out wherever they appear */
  omitKeys?: readonly string[]
}

export async function pdfObjectGraph(
  bytes: Uint8Array,
  options: PdfGraphOptions = {},
): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const omit = new Set((options.omitKeys ?? []).map((k) => PDFName.of(k).toString()))
  const seen = new Map<string, number>()
  const out: string[] = []

  const visit = (obj: PDFObject | undefined): void => {
    if (obj === undefined) {
      out.push('undefined')
      return
    }
    if (obj instanceof PDFRef) {
      const key = obj.toString()
      const id = seen.get(key)
      if (id !== undefined) {
        out.push(`@${id}`)
        return
      }
      const next = seen.size
      seen.set(key, next)
      out.push(`#${next}=`)
      visit(doc.context.lookup(obj))
      return
    }
    if (obj instanceof PDFStream) {
      visit(obj.dict)
      const data = obj instanceof PDFRawStream ? obj.contents : obj.getContents()
      out.push(`stream(${Buffer.from(data).toString('hex')})`)
      return
    }
    if (obj instanceof PDFDict) {
      const entries = obj
        .entries()
        .map(([k, v]) => [k.toString(), v] as const)
        .filter(([k]) => !omit.has(k))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      out.push('<<')
      for (const [k, v] of entries) {
        out.push(k)
        visit(v)
      }
      out.push('>>')
      return
    }
    if (obj instanceof PDFArray) {
      out.push('[')
      for (const item of obj.asArray()) visit(item)
      out.push(']')
      return
    }
    out.push(obj.toString())
  }

  out.push('Root')
  visit(doc.context.trailerInfo.Root)
  out.push('Info')
  visit(doc.context.trailerInfo.Info)
  return out.join(' ')
}

/** How many indirect objects (dictionaries or stream dictionaries) carry `/<key> <value>` */
export async function countDictEntries(
  bytes: Uint8Array,
  key: string,
  value: string,
): Promise<number> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const name = PDFName.of(key)
  let count = 0
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : undefined
    if (dict?.get(name)?.toString() === value) count++
  }
  return count
}
