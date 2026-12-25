import { ParseSpeeds, PDFDocument } from 'pdf-lib'

/**
 * pdf-lib yields to the event loop after every 100 objects it reads and every 50 it writes.
 * On Windows each yield waits for the next ~15 ms timer tick, so nearly all of the time a
 * save took was waiting: a highlight on a 1000-page PDF took 1.5 s, of which 0.1 s was work.
 * 1500 objects (pdf-lib's own "Fast") keeps a pause every few tens of milliseconds, about
 * what the default allowed, without the waits. The bytes written do not depend on it.
 */
export const PDF_LIB_OBJECTS_PER_TICK: number = ParseSpeeds.Fast

const PACED = Symbol.for('genoffice.pdf-lib-paced')

/**
 * Make that pace the default of every pdf-lib load and save in this process, whichever
 * module calls them; a caller that names its own pace keeps it. Done once here rather than
 * at the ~100 call sites, most of which come from upstream. Safe to call again.
 */
export function pacePdfLib(): void {
  const target = PDFDocument as typeof PDFDocument & { [PACED]?: true }
  if (target[PACED]) return
  target[PACED] = true
  const load = PDFDocument.load
  PDFDocument.load = (pdf, options) =>
    load.call(PDFDocument, pdf, { parseSpeed: PDF_LIB_OBJECTS_PER_TICK, ...options })
  const save = PDFDocument.prototype.save
  PDFDocument.prototype.save = function (options) {
    return save.call(this, { objectsPerTick: PDF_LIB_OBJECTS_PER_TICK, ...options })
  }
}
