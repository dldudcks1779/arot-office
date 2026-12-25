// The saved pen, shape and text-box annotations of the file (spec S12), read through the engine
// worker's `readSavedAnnots` (T9). Every call hands the worker the whole file and parses it, and
// that is what it costs: reading all pages takes as long as reading one. So the first page someone
// asks for reads them all, once, and whoever needs saved annotations shares that read
// (`readSavedPages`). One read and one store per opened document object, so a save's reload (a
// new document object) reads the written file again.
import { documentReadPassword } from '../../../edit/readPassword'
import type { PdfEngine } from '../../../engine'
import type { PdfOpenedDocument } from '../../../view'
import type {
  SavedEditableAnnot,
  SavedPageAnnots,
} from '../../../../../../../../pdf/src/shared/saved-annots'

export interface SavedInkStore {
  /** The page's saved annotations; undefined while not read yet. */
  get(pageIndex: number): readonly SavedEditableAnnot[] | undefined
  /** These pages are needed: the first ask reads every page of the file, later ones do nothing. */
  request(pages: readonly number[]): void
  /** Bumped whenever pages arrive. */
  version(): number
  subscribe(listener: () => void): () => void
}

type ReadSaved = PdfEngine['readSavedAnnots']

type ReadModel = Pick<PdfOpenedDocument, 'originalBytes' | 'encrypted' | 'password' | 'pages'>

/** How often a failing read is tried before the document counts as having nothing saved. */
const MAX_READS = 3

const reads = new WeakMap<ReadModel, Promise<readonly SavedPageAnnots[]>>()
const stores = new WeakMap<PdfOpenedDocument, SavedInkStore>()
const NO_SAVED: readonly SavedEditableAnnot[] = []

/** Every page of the document as read, one read for all callers (a failed read is not kept). */
export function readSavedPages(
  model: ReadModel,
  read: ReadSaved,
): Promise<readonly SavedPageAnnots[]> {
  let running = reads.get(model)
  if (!running) {
    const pages = model.pages.map((_, i) => i)
    running = (async () => read(model.originalBytes, pages, documentReadPassword(model)))()
    reads.set(model, running)
    running.catch(() => reads.delete(model))
  }
  return running
}

/** The store of one opened document (created on first use). */
export function savedInkStoreFor(model: PdfOpenedDocument, engine: () => PdfEngine): SavedInkStore {
  let store = stores.get(model)
  if (!store) {
    store = createSavedInkStore(model, (bytes, pages, password) =>
      engine().readSavedAnnots(bytes, pages, password),
    )
    stores.set(model, store)
  }
  return store
}

export function createSavedInkStore(model: ReadModel, read: ReadSaved): SavedInkStore {
  let pages: ReadonlyMap<number, readonly SavedEditableAnnot[]> | null = null
  const listeners = new Set<() => void>()
  let asked = false
  let tries = 0
  let version = 0

  const settle = (answer: readonly SavedPageAnnots[]) => {
    pages = new Map(answer.map((p) => [p.pageIndex, p.annots]))
    version += 1
    for (const listener of [...listeners]) listener()
  }

  // An unreadable file answers no pages, so a rejection means the worker was stopped or failed
  // on the way: the next try starts a new one. With nobody listening the document was closed,
  // which stops the worker too; then the read waits for the next ask.
  const start = () => {
    asked = true
    tries += 1
    void readSavedPages(model, read).then(settle, () => {
      if (tries >= MAX_READS) settle([])
      else if (listeners.size > 0) start()
      else asked = false
    })
  }

  return {
    // a page added while editing is not in the file: nothing saved on it
    get: (pageIndex) =>
      pageIndex >= model.pages.length
        ? NO_SAVED
        : pages
          ? (pages.get(pageIndex) ?? NO_SAVED)
          : undefined,
    request(wanted) {
      if (asked || !wanted.some((p) => p >= 0 && p < model.pages.length)) return
      start()
    },
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// ── "other apps' handwriting is redrawn", once per document (spec S12) ──────

const toldRedraw = new WeakSet<object>()

/** True the first time for `doc` (the document's services object): say it now. */
export function takeRedrawNotice(doc: object): boolean {
  if (toldRedraw.has(doc)) return false
  toldRedraw.add(doc)
  return true
}
