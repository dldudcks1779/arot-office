/**
 * What a page thumbnail tells the window about how the page is turned.
 *
 * The PDF tools window draws a rectangle over a one-page thumbnail and has to
 * turn that rectangle back into page points (the [빠진 곳 직접 지정] flow). It
 * can only do that if the thumbnail carries the quarter turn, because 0 and 180,
 * and 90 and 270, look alike in a picture. These fixtures are made here with
 * pdf-lib: personal data must never enter the repository.
 */
import { describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib'
import { loadPdfium, withDocument, type Pdfium } from '../src/main/text-edit'
import { renderPageThumbs } from '../src/main/page-thumbs'
import type { BlankPagesPdfium } from '../src/main/blank-pages'

const WIDTH_PT = 400
const HEIGHT_PT = 600

/** One marker near the top-left of the unturned page, so a turned copy moves it. */
async function marked(rotation: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([WIDTH_PT, HEIGHT_PT])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('MARK', { x: 30, y: 550, size: 24, font })
  page.setRotation(degrees(rotation))
  return doc.save({ useObjectStreams: false })
}

/** Centre of the drawn pixels, in the thumbnail's own pixels. */
function inkCenter(bgra: Uint8Array, width: number, height: number): { x: number; y: number } {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (bgra[i]! + bgra[i + 1]! + bgra[i + 2]! < 700) {
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
}

describe('page thumbnails carry the quarter turn', () => {
  const cases = [
    { rotation: 0, widthPt: WIDTH_PT, heightPt: HEIGHT_PT, corner: 'top-left' },
    { rotation: 90, widthPt: HEIGHT_PT, heightPt: WIDTH_PT, corner: 'top-right' },
    { rotation: 180, widthPt: WIDTH_PT, heightPt: HEIGHT_PT, corner: 'bottom-right' },
    { rotation: 270, widthPt: HEIGHT_PT, heightPt: WIDTH_PT, corner: 'bottom-left' },
  ] as const

  for (const item of cases) {
    it(`reads ${item.rotation} degrees and keeps the marker in the ${item.corner}`, async () => {
      const m: Pdfium = await loadPdfium()
      const bytes = await marked(item.rotation)
      await withDocument(m, bytes, async (doc) => {
        const result = renderPageThumbs(m as unknown as BlankPagesPdfium, doc, {
          startPage: 1,
          endPage: 1,
          longSide: 200,
        })
        const thumb = result.thumbs[0]
        expect(thumb).toBeDefined()
        if (!thumb) return
        // the size the window is told is the turned one
        expect(thumb.rotation).toBe(item.rotation)
        expect(thumb.widthPt).toBe(item.widthPt)
        expect(thumb.heightPt).toBe(item.heightPt)
        // and the picture has that same proportion, never a squeezed copy
        expect(thumb.width / thumb.height).toBeCloseTo(item.widthPt / item.heightPt, 1)
        const center = inkCenter(thumb.bgra, thumb.width, thumb.height)
        const right = center.x > thumb.width / 2
        const bottom = center.y > thumb.height / 2
        expect(right).toBe(item.corner.endsWith('right'))
        expect(bottom).toBe(item.corner.startsWith('bottom'))
      })
    })
  }
})
