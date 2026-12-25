// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
/**
 * Arot Office checks the exact HWPX export before offering it for writing.
 * A malformed document cannot be saved. A lossy but readable one can be
 * exported to a fresh file with the user's explicit agreement.
 */
export function checkedHwpx(doc) {
  const result = doc.exportHwpxWithReport()
  let copy
  try {
    const report = JSON.parse(result.contentLoss())
    const bytes = result.takeBytes()
    copy = new doc.constructor(bytes)
    if (copy.pageCount() < 1 || !Number.isSafeInteger(report.count)) {
      throw new Error('HWPX export could not be verified')
    }
    const normalize = (text) => text.replace(/\r\n?/g, '\n').normalize('NFC')
    const contentLoss =
      report.count !== 0 ||
      copy.getSectionCount() !== doc.getSectionCount() ||
      normalize(copy.getTextFileUnicode()) !== normalize(doc.getTextFileUnicode())
    return { bytes, contentLoss }
  } finally {
    copy?.free()
    result.free()
  }
}

/**
 * @param {{recovered?: boolean, pageCountBefore?: number, pageCountAfter?: number}} verify
 * @param {(() => boolean | Promise<boolean>) | undefined} compare
 */
export async function hwpReadbackValid(verify, compare) {
  const { recovered, pageCountBefore, pageCountAfter } = verify
  if (
    !Number.isInteger(pageCountBefore) ||
    !Number.isInteger(pageCountAfter) ||
    pageCountAfter < 1
  ) {
    return false
  }
  if (pageCountBefore === pageCountAfter) return recovered === true
  if (!compare) return false
  try {
    return (await compare()) === true
  } catch {
    return false
  }
}

/**
 * Whether the .hwp the engine is about to write holds the open document, when its page count
 * read back differs from the pages on the screen.
 *
 * The engine lays out a document being edited and a file it opens by partly different rules
 * (rows split over pages, merged rows, stored page starts), so the two page counts can differ
 * with nothing wrong in the file. The document is written both ways, as .hwp and as .hwpx, and
 * each is opened again: two independent writers that give the same pages and the open
 * document's own text wrote it whole. Anything else keeps the refusal.
 */
export function savedCopiesAgree(doc, HwpDocumentCtor = doc?.constructor) {
  if (typeof HwpDocumentCtor !== 'function') return false
  const copies = []
  try {
    for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
      copies.push(new HwpDocumentCtor(bytes))
    }
    const [hwp, hwpx] = copies
    const text = doc.getTextFileUnicode()
    return (
      hwp.pageCount() === hwpx.pageCount() &&
      hwp.getSectionCount() === doc.getSectionCount() &&
      hwp.getTextFileUnicode() === text &&
      hwpx.getTextFileUnicode() === text
    )
  } catch {
    return false
  } finally {
    for (const copy of copies) copy?.free?.()
  }
}
