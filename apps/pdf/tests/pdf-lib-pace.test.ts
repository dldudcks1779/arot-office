// @vitest-environment node
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'
import { PDF_LIB_OBJECTS_PER_TICK, pacePdfLib } from '../src/main/pdf-lib-pace'

const FIXED_DATE = new Date('2026-01-01T00:00:00Z')

async function sample(pages: number): Promise<PDFDocument> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.setCreationDate(FIXED_DATE)
  doc.setModificationDate(FIXED_DATE)
  for (let i = 0; i < pages; i++) doc.addPage([200, 200]).drawText(`Page ${i}`, { size: 12 })
  return doc
}

/** How often pdf-lib gave way to the event loop while `work` ran */
async function yieldsDuring(work: () => Promise<unknown>): Promise<number> {
  const timer = vi.spyOn(globalThis, 'setTimeout')
  try {
    await work()
    return timer.mock.calls.length
  } finally {
    timer.mockRestore()
  }
}

describe('pacePdfLib', () => {
  it('drops the waits of load and save without changing a byte', async () => {
    const before = await (await sample(300)).save({ useObjectStreams: false })
    const slowLoad = await yieldsDuring(() => PDFDocument.load(before))
    const slowSave = await yieldsDuring(async () => (await sample(300)).save())

    pacePdfLib()
    pacePdfLib() // a second entry point in the same process

    const after = await (await sample(300)).save({ useObjectStreams: false })
    expect(Buffer.from(after).equals(Buffer.from(before))).toBe(true)
    const fastLoad = await yieldsDuring(() => PDFDocument.load(before))
    const fastSave = await yieldsDuring(async () => (await sample(300)).save())
    expect(slowLoad).toBeGreaterThan(5)
    expect(slowSave).toBeGreaterThan(5)
    expect(fastLoad).toBeLessThanOrEqual(1)
    expect(fastSave).toBeLessThanOrEqual(2)
  })

  it('still yields on a large file, and leaves a named pace alone', async () => {
    pacePdfLib()
    const large = await sample(PDF_LIB_OBJECTS_PER_TICK)
    expect(await yieldsDuring(() => large.save())).toBeGreaterThan(1)
    const small = await sample(100)
    expect(await yieldsDuring(() => small.save({ objectsPerTick: 10 }))).toBeGreaterThan(10)
  })

  it('keeps the other options of a call', async () => {
    pacePdfLib()
    const bytes = await (await sample(1)).save({ useObjectStreams: false })
    expect(Buffer.from(bytes).includes('/ObjStm')).toBe(false)
    const reloaded = await PDFDocument.load(bytes, { updateMetadata: false })
    expect(reloaded.getModificationDate()).toEqual(FIXED_DATE)
  })
})
