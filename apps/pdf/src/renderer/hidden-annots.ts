/**
 * Who draws a touched saved annotation (spec S12 "who draws"). PDF.js draws every
 * saved annotation into the page bitmap until it is touched; one that a pending
 * delete, rewrite or in-place move holds is left out of the bitmap (that one
 * only), and the edit layer draws what replaces it. After a save the reopened
 * file is drawn by PDF.js again as it is.
 *
 * How (PDF.js 6.2, checked against its source): the worker skips an annotation
 * whose entry in the document's annotation storage says `noView: true`
 * (`Annotation.mustBeViewed`). The storage only reaches the worker in
 * `AnnotationMode.ENABLE_STORAGE`, so a page with hidden annotations renders in
 * that mode. ENABLE_STORAGE has no form flag: when the caller asked for
 * ENABLE_FORMS (the HTML form layer draws the fields), the fields that mode
 * leaves to the form layer are hidden the same way. The storage entries are set
 * only around the synchronous start of a render (`withHiddenAnnots`): PDF.js
 * copies the storage there, so nothing stays in the shared storage afterwards.
 *
 * Shared by the PC page (PdfPage.tsx) and the phone's page (PdfPageCanvas.tsx).
 */
import type { EditSnapshot } from './edit-state'

/** PDF.js `AnnotationMode`, kept local so this module does not load PDF.js */
export const PDFJS_ANNOTATION_MODE = {
  DISABLE: 0,
  ENABLE: 1,
  ENABLE_FORMS: 2,
  ENABLE_STORAGE: 3,
} as const

/** PDF.js `AnnotationType.WIDGET` */
const WIDGET = 20

/**
 * The PDF.js annotation id of an object number ("123R"). Saved annotations are
 * addressed by object number throughout the editor (generation 0).
 */
export const pdfjsAnnotId = (objNum: number): string => `${objNum}R`

/**
 * PDF.js ids of the saved annotations to leave out of each page's bitmap: every
 * pending delete (markups, notes and drawn annotations; a rewrite is a delete
 * with a key) and every pending in-place move. Sorted, each once, by original
 * page index; pages with none are absent.
 */
export function hiddenAnnotIdsByPage(
  snapshot: Pick<EditSnapshot, 'annotDeletes'> & Partial<Pick<EditSnapshot, 'annotMoves'>>,
): Map<number, string[]> {
  const sets = new Map<number, Set<string>>()
  const add = (pageIndex: number, objNum: number) => {
    let set = sets.get(pageIndex)
    if (!set) sets.set(pageIndex, (set = new Set()))
    set.add(pdfjsAnnotId(objNum))
  }
  for (const d of snapshot.annotDeletes) add(d.annot.pageIndex, d.annot.objNum)
  for (const m of snapshot.annotMoves ?? []) add(m.annot.pageIndex, m.annot.objNum)
  const out = new Map<number, string[]>()
  for (const [pageIndex, set] of sets) out.set(pageIndex, [...set].sort())
  return out
}

/** A stable string of an id list, for effect dependencies ('' for none) */
export const hiddenAnnotIdsKey = (ids: readonly string[] | undefined): string =>
  ids ? ids.join(',') : ''

/** The part of PDF.js's AnnotationStorage used here */
export interface AnnotStorageLike {
  getRawValue(key: string): unknown
  setValue(key: string, value: Record<string, unknown>): void
  remove(key: string): void
}

/** The part of a PDF.js document proxy used here (test fakes may lack the storage) */
export interface HiddenAnnotDocLike {
  annotationStorage?: AnnotStorageLike
}

/** The part of a PDF.js page proxy used here */
export interface HiddenAnnotPageLike {
  getAnnotations(params?: { intent?: string }): Promise<unknown[]>
}

export interface HiddenAnnotRender {
  /** The annotation mode to render with */
  annotationMode: number
  /** The storage ids to mark `noView` around the render's start (withHiddenAnnots) */
  storageIds: string[]
}

/**
 * Whether ENABLE_FORMS leaves this annotation to the HTML form layer (it then
 * draws no appearance for it): a widget that is not a signature field and is
 * neither drawn without HTML nor on its own canvas (PDF.js WidgetAnnotation).
 */
function formLayerWidget(data: unknown): data is { id: string } {
  if (!data || typeof data !== 'object') return false
  const a = data as Record<string, unknown>
  return (
    a.annotationType === WIDGET &&
    typeof a.id === 'string' &&
    a.fieldType !== 'Sig' &&
    !a.noHTML &&
    !a.hasOwnCanvas
  )
}

/**
 * How to render a page whose `hidden` annotations must stay out of the bitmap.
 * No hidden ids, DISABLE (nothing is drawn anyway) or a document without a
 * storage → the requested mode unchanged.
 */
export async function planHiddenAnnotRender(
  doc: HiddenAnnotDocLike,
  page: HiddenAnnotPageLike,
  hidden: readonly string[],
  requestedMode: number,
): Promise<HiddenAnnotRender> {
  if (
    hidden.length === 0 ||
    requestedMode === PDFJS_ANNOTATION_MODE.DISABLE ||
    !doc.annotationStorage
  ) {
    return { annotationMode: requestedMode, storageIds: [] }
  }
  const ids = new Set(hidden)
  if (requestedMode === PDFJS_ANNOTATION_MODE.ENABLE_FORMS) {
    for (const data of await page.getAnnotations({ intent: 'display' })) {
      if (formLayerWidget(data)) ids.add(data.id)
    }
  }
  return { annotationMode: PDFJS_ANNOTATION_MODE.ENABLE_STORAGE, storageIds: [...ids] }
}

/**
 * Run `start` (a synchronous `page.render(...)` or `page.getOperatorList(...)`
 * call) with `ids` marked `noView` in the storage, and take the marks off again
 * before returning. An id that already has an entry is left alone.
 */
export function withHiddenAnnots<T>(
  storage: AnnotStorageLike | undefined,
  ids: readonly string[],
  start: () => T,
): T {
  if (!storage || ids.length === 0) return start()
  const marked: string[] = []
  for (const id of ids) {
    if (storage.getRawValue(id) !== undefined) continue
    storage.setValue(id, { noView: true })
    marked.push(id)
  }
  try {
    return start()
  } finally {
    for (const id of marked) storage.remove(id)
  }
}
