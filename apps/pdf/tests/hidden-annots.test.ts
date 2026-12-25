// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PDFDocument, rgb } from 'pdf-lib'
import { createCanvas } from '@napi-rs/canvas'
import { AnnotationMode, OPS, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { applySaveRequest } from '../src/main/save-pdf'
import {
  PDFJS_ANNOTATION_MODE,
  hiddenAnnotIdsByPage,
  hiddenAnnotIdsKey,
  pdfjsAnnotId,
  planHiddenAnnotRender,
  withHiddenAnnots,
} from '../src/renderer/hidden-annots'
import type { EditSnapshot } from '../src/renderer/edit-state'

/**
 * Who draws a touched saved annotation (spec S12 "who draws"): PDF.js keeps
 * drawing every saved annotation in the page bitmap except the ones a pending
 * delete, rewrite or move holds; those are left out of the bitmap through
 * PDF.js's annotation storage (`noView`), one annotation at a time.
 */

describe('the annotation-mode constants', () => {
  it('match PDF.js', () => {
    expect(PDFJS_ANNOTATION_MODE).toEqual({
      DISABLE: AnnotationMode.DISABLE,
      ENABLE: AnnotationMode.ENABLE,
      ENABLE_FORMS: AnnotationMode.ENABLE_FORMS,
      ENABLE_STORAGE: AnnotationMode.ENABLE_STORAGE,
    })
  })
})

describe('hiddenAnnotIdsByPage', () => {
  const drawn = (pageIndex: number, objNum: number, type: 'ink' | 'square' | 'freetext') => ({
    pageIndex,
    objNum,
    type,
    rect: [0, 0, 10, 10] as [number, number, number, number],
  })

  it('collects deletes, rewrites and moves by page as PDF.js ids, sorted and once each', () => {
    const snapshot: Pick<EditSnapshot, 'annotDeletes' | 'annotMoves'> = {
      annotDeletes: [
        { id: 'a', annot: drawn(0, 12, 'ink') },
        { id: 'b', annot: drawn(0, 7, 'square'), replaceKey: 'k1' },
        {
          id: 'c',
          annot: { pageIndex: 2, objNum: 30, type: 'highlight', quads: [], rect: [0, 0, 1, 1] },
        },
      ],
      annotMoves: [
        { id: 'm', annot: drawn(1, 40, 'freetext'), dx: 5, dy: 0 },
        { id: 'n', annot: drawn(0, 12, 'ink'), dx: 1, dy: 1 },
      ],
    }
    const byPage = hiddenAnnotIdsByPage(snapshot)
    expect([...byPage.entries()].sort(([a], [b]) => a - b)).toEqual([
      [0, ['12R', '7R']],
      [1, ['40R']],
      [2, ['30R']],
    ])
  })

  it('is empty without pending deletes or moves (the mobile buckets may be absent)', () => {
    expect(hiddenAnnotIdsByPage({ annotDeletes: [] }).size).toBe(0)
  })

  it('names ids the way PDF.js does and keys a list for effect dependencies', () => {
    expect(pdfjsAnnotId(123)).toBe('123R')
    expect(hiddenAnnotIdsKey(undefined)).toBe('')
    expect(hiddenAnnotIdsKey(['12R', '7R'])).toBe('12R,7R')
  })
})

/** A page with an ink stroke, a square, a highlight and a text field */
async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([300, 400])
  const form = doc.getForm()
  const field = form.createTextField('name')
  field.setText('value')
  field.addToPage(doc.getPage(0), {
    x: 20,
    y: 340,
    width: 150,
    height: 30,
    textColor: rgb(0, 0, 0),
  })
  const blank = await doc.save({ useObjectStreams: false })
  const out = await applySaveRequest(blank, {
    path: '/x.pdf',
    markups: [
      {
        pageIndex: 0,
        type: 'highlight',
        color: [1, 1, 0],
        quads: [[10, 40, 90, 40, 10, 20, 90, 20]],
      },
    ],
    drawings: [
      { pageIndex: 0, kind: 'ink', color: [1, 0, 0], width: 6, paths: [[50, 100, 150, 100]] },
      { pageIndex: 0, kind: 'rect', color: [0, 0, 1], width: 6, rect: [180, 200, 260, 280] },
    ],
    formValues: [],
    stamps: [],
  })
  return out.bytes
}

async function withPage<T>(fn: (doc: PDFDocumentProxy, page: PDFPageProxy) => Promise<T>) {
  const task = getDocument({ data: await samplePdf() })
  const doc = await task.promise
  try {
    return await fn(doc, await doc.getPage(1))
  } finally {
    await task.destroy()
  }
}

async function annotIdsDrawn(page: PDFPageProxy, annotationMode: number): Promise<string[]> {
  const list = await page.getOperatorList({ annotationMode })
  const ids: string[] = []
  list.fnArray.forEach((fn, i) => {
    if (fn === OPS.beginAnnotation) ids.push(String((list.argsArray[i] as unknown[])[0]))
  })
  return ids
}

/** ids of the page's annotations by subtype */
async function idsBySubtype(page: PDFPageProxy): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const a of await page.getAnnotations()) out[String(a.subtype)] = String(a.id)
  return out
}

describe('leaving touched annotations out of the PDF.js page bitmap', () => {
  it('draws everything but the hidden annotation, then forgets it', async () => {
    await withPage(async (doc, page) => {
      const ids = await idsBySubtype(page)
      const all = await annotIdsDrawn(page, AnnotationMode.ENABLE)
      expect(all).toEqual(expect.arrayContaining([ids.Ink, ids.Square, ids.Highlight, ids.Widget]))

      const plan = await planHiddenAnnotRender(doc, page, [ids.Ink!], AnnotationMode.ENABLE)
      expect(plan.annotationMode).toBe(AnnotationMode.ENABLE_STORAGE)
      const drawn = await withHiddenAnnots(doc.annotationStorage, plan.storageIds, () =>
        annotIdsDrawn(page, plan.annotationMode),
      )
      expect(drawn).not.toContain(ids.Ink)
      expect([...drawn].sort()).toEqual(all.filter((id) => id !== ids.Ink).sort())
      // the storage is left as it was: the next render draws the stroke again
      expect(doc.annotationStorage.size).toBe(0)
      expect(await annotIdsDrawn(page, AnnotationMode.ENABLE_STORAGE)).toContain(ids.Ink)
    })
  })

  it('keeps the form-field rule of ENABLE_FORMS while hiding', async () => {
    await withPage(async (doc, page) => {
      const ids = await idsBySubtype(page)
      const forms = await annotIdsDrawn(page, AnnotationMode.ENABLE_FORMS)
      expect(forms).not.toContain(ids.Widget)
      const plan = await planHiddenAnnotRender(
        doc,
        page,
        [ids.Square!, ids.Highlight!],
        AnnotationMode.ENABLE_FORMS,
      )
      const drawn = await withHiddenAnnots(doc.annotationStorage, plan.storageIds, () =>
        annotIdsDrawn(page, plan.annotationMode),
      )
      expect([...drawn].sort()).toEqual(
        forms.filter((id) => id !== ids.Square && id !== ids.Highlight).sort(),
      )
    })
  })

  it('changes nothing with no hidden ids, with DISABLE, or without a storage', async () => {
    await withPage(async (doc, page) => {
      expect(await planHiddenAnnotRender(doc, page, [], AnnotationMode.ENABLE_FORMS)).toEqual({
        annotationMode: AnnotationMode.ENABLE_FORMS,
        storageIds: [],
      })
      expect(await planHiddenAnnotRender(doc, page, ['5R'], AnnotationMode.DISABLE)).toEqual({
        annotationMode: AnnotationMode.DISABLE,
        storageIds: [],
      })
      expect(await planHiddenAnnotRender({}, page, ['5R'], AnnotationMode.ENABLE)).toEqual({
        annotationMode: AnnotationMode.ENABLE,
        storageIds: [],
      })
      expect(withHiddenAnnots(undefined, ['5R'], () => 42)).toBe(42)
    })
  })

  it('does not paint the hidden stroke into the bitmap', async () => {
    await withPage(async (doc, page) => {
      const ids = await idsBySubtype(page)
      const viewport = page.getViewport({ scale: 1 })
      const paint = async (hidden: string[]) => {
        const canvas = createCanvas(viewport.width, viewport.height)
        const context = canvas.getContext('2d')
        const plan = await planHiddenAnnotRender(doc, page, hidden, AnnotationMode.ENABLE_FORMS)
        await withHiddenAnnots(
          doc.annotationStorage,
          plan.storageIds,
          () =>
            page.render({
              canvas: canvas as unknown as HTMLCanvasElement,
              canvasContext: context as unknown as CanvasRenderingContext2D,
              viewport,
              annotationMode: plan.annotationMode,
            }).promise,
        )
        // PDF (100, 100) on a 400pt page is canvas (100, 300): the red stroke's middle
        return Array.from(context.getImageData(100, 300, 1, 1).data)
      }
      const shown = await paint([])
      expect(shown[0]).toBeGreaterThan(200)
      expect(shown[1]).toBeLessThan(60)
      const hidden = await paint([ids.Ink!])
      expect(hidden.slice(0, 3)).toEqual([255, 255, 255])
    })
  })
})
