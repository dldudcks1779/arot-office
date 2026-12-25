/**
 * A file carrying every annotation kind the ink tools write (ink spec S13, S15) next
 * to the ones the annotation list and the AI already read:
 *  - page 1: the line "Hello world", a highlight over "Hello", a note "Look here",
 *    a pen group of two strokes (/GenOfficeInk), a hand highlighter stroke
 *    (/IT /InkHighlight), an ink signature (/GenOfficeSignature) and a text box
 *    (FreeText with /GenOfficeText, /DA and /T);
 *  - page 2: grown by a margin (/GenOfficeOriginalBox) with a second text box.
 * The readers must list what they list and pass the new kinds by without an error.
 */
import {
  PDFBool,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
  type PDFDict,
  type PDFPage,
} from 'pdf-lib'
import { appendAnnot } from '../../src/main/annot-write'
import { addInkAnnot } from '../../src/main/ink-annot'
import { growPageMargin } from '../../src/main/page-margin'

/** The first text box's text: two lines, the list shows the first */
export const FREETEXT_TEXT = 'First line\nSecond line'
export const FREETEXT_RECT: [number, number, number, number] = [60, 200, 260, 260]
export const SECOND_FREETEXT_TEXT = 'Margin box'
/** Quads over "Hello" of the page's line at y 400 */
export const HELLO_QUADS = [[40, 414, 78, 414, 40, 398, 78, 398]]

const NOW = Date.UTC(2026, 11, 21, 3, 4, 5)

function addRaw(doc: PDFDocument, page: PDFPage, fields: Record<string, unknown>): PDFDict {
  const dict = doc.context.obj({ Type: 'Annot', F: 4, P: page.ref, ...fields }) as PDFDict
  appendAnnot(doc, page, doc.context.register(dict))
  return dict
}

function addFreeText(
  doc: PDFDocument,
  page: PDFPage,
  rect: [number, number, number, number],
  text: string,
): void {
  const box = addRaw(doc, page, { Subtype: 'FreeText', Rect: rect, BS: { W: 0 } })
  box.set(PDFName.of('Contents'), PDFHexString.fromText(text))
  box.set(PDFName.of('DA'), PDFString.of('/Helv 12 Tf 0 0 1 rg'))
  box.set(PDFName.of('T'), PDFHexString.fromText('Lee'))
  box.set(
    PDFName.of('GenOfficeText'),
    doc.context.obj({ V: 1, Font: 'Sans', Bold: PDFBool.False, Size: 12, Color: [0, 0, 1] }),
  )
}

export async function inkKindsPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const first = doc.addPage([400, 500])
  first.drawText('Hello world', { x: 40, y: 400, size: 14, font })

  const highlight = addRaw(doc, first, {
    Subtype: 'Highlight',
    Rect: [40, 398, 78, 414],
    QuadPoints: HELLO_QUADS[0]!,
    C: [1, 0.9, 0.2],
  })
  highlight.set(PDFName.of('T'), PDFHexString.fromText('Kim'))
  const note = addRaw(doc, first, { Subtype: 'Text', Rect: [300, 300, 320, 318], C: [1, 1, 0] })
  note.set(PDFName.of('Contents'), PDFHexString.fromText('Look here'))
  note.set(PDFName.of('T'), PDFHexString.fromText('Kim'))

  const ink = {
    pageIndex: 0,
    kind: 'ink' as const,
    color: [0.1, 0.2, 0.9] as [number, number, number],
  }
  addInkAnnot(
    doc,
    first,
    {
      ...ink,
      width: 2,
      tool: 'ballpoint',
      paths: [
        [50, 120, 80, 130, 110, 125],
        [60, 100, 90, 104],
      ],
    },
    { author: 'Kim', nowMs: NOW },
  )
  addInkAnnot(
    doc,
    first,
    { ...ink, color: [1, 0.85, 0.1], width: 12, tool: 'highlighter', paths: [[40, 406, 120, 406]] },
    { author: 'Kim', nowMs: NOW },
  )
  addInkAnnot(
    doc,
    first,
    {
      ...ink,
      width: 1.5,
      tool: 'ballpoint',
      signature: true,
      paths: [[200, 60, 240, 80, 280, 62]],
    },
    { author: 'Kim', nowMs: NOW },
  )
  addFreeText(doc, first, FREETEXT_RECT, FREETEXT_TEXT)

  const second = doc.addPage([400, 500])
  second.drawText('Second page', { x: 40, y: 400, size: 14, font })
  growPageMargin(second, 'right', 100)
  addFreeText(doc, second, [420, 300, 490, 340], SECOND_FREETEXT_TEXT)

  return doc.save({ useObjectStreams: false })
}
