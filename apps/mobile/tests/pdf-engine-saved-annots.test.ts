/**
 * The engine worker's saved-annotation read (spec S12): the phone asks the
 * worker for the editable pen, shape and text-box annotations of the pages it
 * shows, and gets the PC channel's shape back over the worker messages.
 */
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName } from 'pdf-lib'
import {
  createPdfEngineClient,
  type EngineWorkerLike,
} from '../src/renderer/editors/pdf/engine/client'
import { handleEngineRequest } from '../src/renderer/editors/pdf/engine/dispatch'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import type {
  PdfEngineRequest,
  PdfEngineResponse,
} from '../src/renderer/editors/pdf/engine/protocol'
import type { SavedPageAnnots } from '../../pdf/src/shared/saved-annots'

/**
 * A worker stand-in answering through the real dispatch. The answer is cloned as
 * postMessage does (the request is not: jsdom's structuredClone makes byte arrays
 * of another realm, which pdf-lib refuses; a real worker has no such split).
 */
class CloningWorker implements EngineWorkerLike {
  onmessage: ((event: { data: PdfEngineResponse }) => void) | null = null
  onerror: ((event: { message?: string }) => void) | null = null
  readonly ops: string[] = []
  postMessage(message: PdfEngineRequest): void {
    this.ops.push(message.op)
    void handleEngineRequest(message).then((data) =>
      queueMicrotask(() => this.onmessage?.({ data: structuredClone(data) })),
    )
  }
  terminate(): void {}
}

async function samplePdf(): Promise<{ bytes: Uint8Array; ink: number; square: number }> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 400])
  doc.addPage([300, 400])
  const add = (fields: Record<string, unknown>) => {
    const ref = doc.context.register(doc.context.obj({ Type: 'Annot', F: 4, ...fields }))
    page.node.addAnnot(ref)
    return ref.objectNumber
  }
  const ink = add({
    Subtype: 'Ink',
    Rect: [10, 10, 80, 60],
    InkList: [
      [12, 12, 40, 50],
      [50, 12, 78, 58],
    ],
    C: [1, 0, 0],
  })
  const square = add({
    Subtype: 'Square',
    Rect: [100, 100, 200, 150],
    BS: { W: 2 },
    LE: [PDFName.of('None'), PDFName.of('None')],
  })
  add({ Subtype: 'FreeText', Rect: [10, 200, 30, 300], Rotate: 90 })
  return { bytes: await doc.save({ useObjectStreams: false }), ink, square }
}

describe('readSavedAnnots engine operation', () => {
  it('answers the asked pages through the worker, as the in-thread engine does', async () => {
    const { bytes, ink, square } = await samplePdf()
    const worker = new CloningWorker()
    const engine = createPdfEngineClient({ createWorker: () => worker })
    try {
      const pages: SavedPageAnnots[] = await engine.readSavedAnnots(bytes.slice(), [0, 1])
      expect(worker.ops).toEqual(['readSavedAnnots'])
      expect(pages.map((p) => p.pageIndex)).toEqual([0, 1])
      expect(pages[0]!.annots).toMatchObject([
        {
          type: 'ink',
          objNum: ink,
          ours: false,
          paths: [
            [12, 12, 40, 50],
            [50, 12, 78, 58],
          ],
        },
        { type: 'square', objNum: square, width: 2, points: [101, 101, 199, 149] },
        { type: 'freetext', rect: [10, 200, 30, 300], textRotation: 90 },
      ])
      expect(pages[1]).toEqual({
        pageIndex: 1,
        annots: [],
        originalBox: null,
        marginBoxChanged: false,
        marginAnnots: [],
      })
      const inThread = await createInThreadPdfEngine().readSavedAnnots(bytes.slice(), [0, 1])
      expect(pages).toEqual(inThread)
    } finally {
      engine.dispose()
    }
  }, 60_000)

  it('answers nothing for a file it cannot read', async () => {
    const engine = createInThreadPdfEngine()
    expect(await engine.readSavedAnnots(new Uint8Array([1, 2, 3]), [0])).toEqual([])
  })
})
