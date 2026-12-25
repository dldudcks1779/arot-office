/**
 * Draw annotations and filled form fields into the page, for tools that place whole pages
 * inside new ones (N-up): an embedded page carries its content only, so a highlight, a note
 * or a filled field would be gone from the result without a word.
 *
 * The same PDFium flatten as the PDF editor's flattened copy (apps/pdf annot-flatten.ts). A
 * file with nothing to draw in is returned as it came.
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFRawStream,
  PDFTextField,
  StandardFonts,
  decodePDFRawStream,
  type PDFField,
  type PDFFont,
} from 'pdf-lib'
import { withPdfiumDocument, type PdfiumDocModule } from './pdfium'

/** the PDFium calls this needs */
export interface FlattenPdfium extends PdfiumDocModule {
  _FPDF_GetPageCount(doc: number): number
  _FPDF_LoadPage(doc: number, index: number): number
  _FPDF_ClosePage(page: number): void
  _FPDFPage_GetAnnotCount(page: number): number
  _FPDFPage_Flatten(page: number, usage: number): number
  _PDFiumExt_OpenFileWriter(): number
  _PDFiumExt_CloseFileWriter(writer: number): void
  _PDFiumExt_GetFileWriterSize(writer: number): number
  _PDFiumExt_GetFileWriterData(writer: number, buffer: number, size: number): number
  _FPDF_SaveAsCopy(doc: number, writer: number, flags: number): number
}

/** `FPDFPage_Flatten` with FLAT_NORMALDISPLAY; 0 is its failure code */
const FLAT_NORMALDISPLAY = 0
const FLATTEN_FAILED = 0
/** FPDF_NO_INCREMENTAL: write the whole file */
const NO_INCREMENTAL = 2

/** A font that can write `text` (Korean too), embedded in `doc` */
export type FieldTextFont = (doc: PDFDocument, text: string) => Promise<PDFFont>

/** The file asks its reader to draw the fields: what is stored for them may be old or empty */
function leavesFieldsToReader(doc: PDFDocument): boolean {
  const form = doc.catalog.lookup(PDFName.of('AcroForm'))
  return form instanceof PDFDict && form.lookup(PDFName.of('NeedAppearances')) === PDFBool.True
}

function fieldText(field: PDFField): string {
  if (field instanceof PDFTextField) return field.getText() ?? ''
  if (field instanceof PDFDropdown) return field.getSelected().join(' ')
  return ''
}

/** Whether a stored look writes text at all */
function writesText(look: unknown): boolean {
  if (!(look instanceof PDFRawStream)) return false
  const content = decodePDFRawStream(look).decode()
  return /T[jJ]\b/.test(new TextDecoder('latin1').decode(content))
}

/**
 * Field values stored for the reader to draw, drawn. Saving a value Helvetica cannot write
 * (Korean) keeps the old look of the field and sets NeedAppearances; PDFium's flatten takes the
 * stored look, so the value would be gone from the sheet.
 */
export async function drawFieldValues(
  bytes: Uint8Array,
  textFont: FieldTextFont,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  if (!leavesFieldsToReader(doc)) return bytes
  const helvetica = await doc.embedFont(StandardFonts.Helvetica)
  const writable = (text: string): boolean => {
    try {
      helvetica.encodeText(text)
      return true
    } catch {
      return false
    }
  }
  const undrawn: { field: PDFTextField | PDFDropdown; text: string }[] = []
  for (const field of doc.getForm().getFields()) {
    if (!(field instanceof PDFTextField || field instanceof PDFDropdown)) continue
    const text = fieldText(field)
    if (!text) continue
    const drawn = field.acroField
      .getWidgets()
      .every((widget) => writesText(doc.context.lookup(widget.getAppearances()?.normal)))
    if (!drawn || !writable(text)) undrawn.push({ field, text })
  }
  if (undrawn.length === 0) return bytes
  const font = await textFont(doc, undrawn.map(({ text }) => text).join(''))
  for (const { field } of undrawn) field.updateAppearances(font)
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false })
}

/** Whether any page has an annotation or field that draws something (links do not) */
export async function hasDrawnAnnots(bytes: Uint8Array): Promise<boolean> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  if (leavesFieldsToReader(doc)) return true
  return doc.getPages().some((page) => {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (!annots) return false
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i)
      if (annot instanceof PDFDict && annot.lookup(PDFName.of('AP')) instanceof PDFDict) return true
    }
    return false
  })
}

export function flattenAnnotsWith(m: FlattenPdfium, bytes: Uint8Array): Promise<Uint8Array> {
  return withPdfiumDocument(m, bytes, null, (doc) => {
    const count = m._FPDF_GetPageCount(doc)
    for (let i = 0; i < count; i++) {
      const page = m._FPDF_LoadPage(doc, i)
      if (!page) throw new Error(`could not load page ${i + 1}`)
      try {
        if (m._FPDFPage_GetAnnotCount(page) === 0) continue
        if (m._FPDFPage_Flatten(page, FLAT_NORMALDISPLAY) === FLATTEN_FAILED) {
          throw new Error(`could not draw the annotations of page ${i + 1}`)
        }
      } finally {
        m._FPDF_ClosePage(page)
      }
    }
    const writer = m._PDFiumExt_OpenFileWriter()
    try {
      if (!m._FPDF_SaveAsCopy(doc, writer, NO_INCREMENTAL)) throw new Error('could not save')
      const size = m._PDFiumExt_GetFileWriterSize(writer)
      const buf = m._malloc(size)
      try {
        m._PDFiumExt_GetFileWriterData(writer, buf, size)
        return Uint8Array.from(m.HEAPU8.subarray(buf, buf + size))
      } finally {
        m._free(buf)
      }
    } finally {
      m._PDFiumExt_CloseFileWriter(writer)
    }
  })
}
