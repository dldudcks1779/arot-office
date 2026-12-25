/**
 * An opened PowerPoint deck for the mobile reader: the PC engine's model plus what a
 * reading screen asks of it (render data per slide, notes, hidden flag, plain text,
 * freehand ink annotations) and the `blob:` URLs of the media those slides show. No UI here.
 *
 * The engine keeps every inflated zip part in its archive; this module keeps no reference
 * to the input bytes. Render data is cached per slide until `releaseSlide`, which also lets
 * go of that slide's media URLs. Load this module with a dynamic import: it pulls in the
 * engine.
 */
import {
  addPicture,
  deleteElement,
  getSlideHidden,
  getSlideNotes,
  notesPathForSlide,
  openPptx,
  patchSlideXml,
  savePptx,
  setSlideNotes,
  type OpenedPptx,
  type Slide,
  type SlideElement,
} from '@genoffice/pptx-engine'
import { buildRenderSlide, type RenderSlide } from '@genoffice/pptx-render'
import {
  INK_NAME_PREFIX,
  decodeInkPayload,
  type InkRaster,
} from '../../../../../../slides/src/renderer/ink'
import { createSlideMediaStore, type SlideMediaStore } from './media'
import { hasPptxRedactionTrace } from './pptxRedaction'
import { slideText } from './text'

/** Why a deck did not open: over the engine's zip limits, or not a readable deck */
export type PptxOpenFailure = 'too-large' | 'damaged'

/** Thrown by `openDeck`; the screen shows its "cannot open" message for both reasons */
export class PptxOpenError extends Error {
  readonly reason: PptxOpenFailure
  constructor(reason: PptxOpenFailure, cause: unknown) {
    super(
      `pptx open failed (${reason}): ${cause instanceof Error ? cause.message : String(cause)}`,
      {
        cause,
      },
    )
    this.name = 'PptxOpenError'
    this.reason = reason
  }
}

/** Diff of package archive entries changed by one speaker-note write (null = absent part). */
export interface PptxArchivePatch {
  readonly before: ReadonlyMap<string, Uint8Array | null>
  readonly after: ReadonlyMap<string, Uint8Array | null>
}

/** Slide-model and archive snapshot for one ink mutation (undo/redo restores exact original bytes). */
export interface PptxInkSnapshot {
  readonly slideIndex: number
  readonly elements: readonly SlideElement[]
  readonly bodyPrefix: string
  readonly bodySuffix: string
  readonly structureDirty: boolean
  readonly entries: ReadonlyMap<string, Uint8Array | null>
}

export interface PptxInkPatch {
  readonly slideIndex: number
  readonly before: PptxInkSnapshot
  readonly after: PptxInkSnapshot
}

export interface PptxDeck {
  readonly slideCount: number
  /** Slide size in EMU */
  readonly size: { readonly cx: number; readonly cy: number }
  /** Part path of a slide (ppt/slides/slideN.xml): the saved reading position's identity */
  slidePath(index: number): string
  /** Index of the slide with that part path, or -1 */
  indexOfPath(partPath: string): number
  /** Render data at that width (cached until released or asked at another width) */
  renderSlide(index: number, fitWidthPx: number): RenderSlide
  /** Drops the slide's render data and the media URLs only it holds */
  releaseSlide(index: number): void
  /** Speaker notes, lines separated by LF ('' when none) */
  slideNotes(index: number): string
  /**
   * Writes speaker notes for one slide (plain text, lines separated by LF). Refused (false)
   * for notes that carried a hidden-text mark when opened: see `marksAtOpen`.
   */
  setSlideNotes(index: number, text: string): boolean
  /**
   * Writes speaker notes and returns the exact archive entry diff (null if unchanged, failed,
   * or refused for notes that carried a hidden-text mark when opened)
   */
  editSlideNotes(index: number, text: string): PptxArchivePatch | null
  /** Applies a previously captured archive entry snapshot (null deletes a created part) */
  applyArchiveSnapshot(snapshot: ReadonlyMap<string, Uint8Array | null>): void
  /**
   * Adds one freehand ink stroke as a transparent 2x PNG `<p:pic>` matching PC `apps/slides`
   * (`aislides-ink` name + vector JSON `descr`). Returns the created element id and undo patch.
   */
  addSlideInk(
    index: number,
    raster: InkRaster,
    fitWidthPx: number,
  ): { readonly elementId: string; readonly patch: PptxInkPatch } | null
  /**
   * Deletes erasable ink picture elements on a slide and cleans up orphaned media/rels.
   * Refuses non-ink elements and any element carrying a redaction trace.
   */
  deleteSlideElements(
    index: number,
    elementIds: readonly string[],
  ): { readonly deleted: number; readonly patch: PptxInkPatch } | null
  /** Element ids of all erasable ink strokes currently on the slide. */
  inkElementIds(index: number): string[]
  /** Restores a slide's elements, structureDirty flag, and archive entries from an ink snapshot. */
  applyInkSnapshot(snapshot: PptxInkSnapshot): void
  /** Serializes the deck to .pptx bytes with the PC engine */
  saveBytes(): Promise<Uint8Array>
  /** Hidden in slide shows (<p:sld show="0">) */
  isHidden(index: number): boolean
  /** Text of the slide's boxes, tables and groups, one paragraph per line */
  slideText(index: number): string
  /** Raw XML of the slide part and of its notes part (null when absent), for the AI's redaction check */
  partXml(index: number): { readonly slide: string | null; readonly notes: string | null }
  /**
   * Hidden-text marks as the deck was opened, for the AI: whether the slide's notes part carried
   * any trace of a mark, and whether a part (slide or notes) that carried one has changed since.
   * Ink additions/deletions that leave every non-ink and redacted element byte-identical do not
   * trigger a false positive on marked slides; any other change fails closed.
   */
  marksAtOpen(index: number): { readonly notesMarked: boolean; readonly markedPartChanged: boolean }
  /** Revokes every URL and drops the deck; later calls throw */
  dispose(): void
}

function openFailure(err: unknown): PptxOpenError {
  const message = err instanceof Error ? err.message : String(err)
  // The zip gates (engine and @genoffice/zip-gate) reject over-limit packages with this prefix
  return new PptxOpenError(/^zip rejected\b/.test(message) ? 'too-large' : 'damaged', err)
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function diffArchiveEntries(
  prev: ReadonlyMap<string, Uint8Array>,
  next: ReadonlyMap<string, Uint8Array>,
): PptxArchivePatch {
  const before = new Map<string, Uint8Array | null>()
  const after = new Map<string, Uint8Array | null>()
  for (const [path, nextBytes] of next) {
    const prevBytes = prev.get(path)
    if (prevBytes !== nextBytes) {
      before.set(path, prevBytes ?? null)
      after.set(path, nextBytes)
    }
  }
  for (const [path, prevBytes] of prev) {
    if (!next.has(path)) {
      before.set(path, prevBytes)
      after.set(path, null)
    }
  }
  return { before, after }
}

function isElementDirty(el: SlideElement): boolean {
  return !!(
    el.dirty ||
    el.dirtyTransform ||
    el.dirtyFill ||
    el.dirtyStroke ||
    el.dirtySrcRect ||
    el.dirtyPPr
  )
}

interface InkEligibilityCacheEntry {
  readonly name: string | undefined
  readonly descr: string | undefined
  readonly originalXml: string
  readonly dirty: boolean
  readonly result: boolean
}

const erasableInkCache = new WeakMap<SlideElement, InkEligibilityCacheEntry>()

/** True only for a clean PC/mobile freehand ink picture carrying no redaction mark. */
function isErasableInkElement(el: SlideElement): boolean {
  if (el.type !== 'picture') return false
  const dirty = isElementDirty(el)
  const cached = erasableInkCache.get(el)
  if (
    cached &&
    cached.name === el.name &&
    cached.descr === el.descr &&
    cached.originalXml === el.anchor.originalXml &&
    cached.dirty === dirty
  ) {
    return cached.result
  }
  const result =
    !dirty &&
    !!el.name?.startsWith(INK_NAME_PREFIX) &&
    !!el.descr &&
    decodeInkPayload(el.descr) !== null &&
    !hasPptxRedactionTrace(el.anchor.originalXml)
  erasableInkCache.set(el, {
    name: el.name,
    descr: el.descr,
    originalXml: el.anchor.originalXml,
    dirty,
    result,
  })
  return result
}

/** Opens a deck. Rejects with `PptxOpenError` when the engine refuses the bytes. */
export async function openDeck(bytes: Uint8Array): Promise<PptxDeck> {
  let opened: OpenedPptx
  try {
    opened = await openPptx(bytes)
  } catch (err) {
    throw openFailure(err)
  }
  return wrapDeck(opened)
}

function wrapDeck(source: OpenedPptx): PptxDeck {
  let opened: OpenedPptx | null = source
  let media: SlideMediaStore | null = createSlideMediaStore(source.archive)
  const renders = new Map<number, { widthPx: number; slide: RenderSlide }>()
  const texts = new Map<number, string>()
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  // the parts as opened (references only: the engine replaces an entry's bytes when it writes it)
  const openedEntries = new Map(source.archive.entries)
  const openedTrace = new Map<string, boolean>()
  // Non-ink (and any redacted) elements captured per slide at open, for ink-safe redaction checks
  const openedProtected = new Map<
    string,
    ReadonlyArray<{ readonly id: string; readonly xml: string }>
  >()
  for (const slide of source.deck.slides) {
    openedProtected.set(
      slide.path,
      slide.elements
        .filter((el) => !isErasableInkElement(el))
        .map((el) => ({ id: el.id, xml: el.anchor.originalXml })),
    )
  }

  const markedAtOpen = (path: string | null): boolean => {
    if (path === null) return false
    let traced = openedTrace.get(path)
    if (traced === undefined) {
      const bytes = openedEntries.get(path)
      traced = bytes ? hasPptxRedactionTrace(decoder.decode(bytes)) : false
      openedTrace.set(path, traced)
    }
    return traced
  }
  const sameBytes = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean => {
    if (a === b) return true
    if (!a || !b || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
  }
  const slideCount = source.deck.slides.length
  const size = { cx: source.deck.size.cx, cy: source.deck.size.cy }

  const live = (): { opened: OpenedPptx; media: SlideMediaStore } => {
    if (!opened || !media) throw new Error('pptx deck is disposed')
    return { opened, media }
  }
  const slideAt = (index: number): Slide => {
    const { opened } = live()
    const slide = Number.isInteger(index) ? opened.deck.slides[index] : undefined
    if (!slide) throw new RangeError(`slide index ${index} is outside 0..${slideCount - 1}`)
    return slide
  }

  // The engine rewrites a notes body with one run style and drops the hidden-text marks, so
  // notes that carried a mark when opened stay as they are on mobile
  const notesMarkedAtOpen = (slidePath: string): boolean =>
    markedAtOpen(notesPathForSlide(live().opened.archive, slidePath))

  /**
   * Verifies that a slide's only differences from open are clean ink `<p:pic>` additions/deletions:
   * every non-ink and redacted element from open is still present with identical raw XML and no
   * dirty flags, and raw archive bytes (if written) match `patchSlideXml(slide)` exactly.
   */
  const slideOnlyInkChanged = (slide: Slide): boolean => {
    const { archive } = live().opened
    const protectedList = openedProtected.get(slide.path)
    if (!protectedList) return false
    let cursor = 0
    for (const el of slide.elements) {
      const expected = protectedList[cursor]
      if (expected && el.id === expected.id) {
        if (el.anchor.originalXml !== expected.xml || isElementDirty(el)) return false
        cursor += 1
      } else {
        if (!isErasableInkElement(el) || isElementDirty(el)) return false
      }
    }
    if (cursor !== protectedList.length) return false
    const liveBytes = archive.entries.get(slide.path)
    if (!sameBytes(openedEntries.get(slide.path), liveBytes)) {
      if (!sameBytes(liveBytes, encoder.encode(patchSlideXml(slide)))) return false
    }
    return true
  }

  return {
    slideCount,
    size,
    slidePath: (index) => slideAt(index).path,
    indexOfPath: (partPath) => live().opened.deck.slides.findIndex((s) => s.path === partPath),
    renderSlide(index, fitWidthPx) {
      const slide = slideAt(index)
      const cached = renders.get(index)
      if (cached && cached.widthPx === fitWidthPx) return cached.slide
      const { opened, media } = live()
      try {
        const render = buildRenderSlide(slide, opened.deck.size, {
          fitWidthPx,
          media: media.resolverFor(index),
          slideNo: index + 1,
        })
        renders.set(index, { widthPx: fitWidthPx, slide: render })
        return render
      } catch (err) {
        // A slide that cannot be drawn keeps nothing alive
        renders.delete(index)
        media.release(index)
        throw err
      }
    },
    releaseSlide(index) {
      renders.delete(index)
      media?.release(index)
    },
    slideNotes(index) {
      const slide = slideAt(index)
      // Some writers keep CR LF inside a note paragraph; lines are LF for display and search
      return getSlideNotes(live().opened.archive, slide.path).replace(/\r\n?/g, '\n')
    },
    setSlideNotes(index, text) {
      const slide = slideAt(index)
      if (notesMarkedAtOpen(slide.path)) return false
      return setSlideNotes(live().opened, index, text)
    },
    editSlideNotes(index, text) {
      const slide = slideAt(index)
      if (notesMarkedAtOpen(slide.path)) return null
      const { opened } = live()
      const prev = new Map(opened.archive.entries)
      if (!setSlideNotes(opened, index, text)) return null
      const diff = diffArchiveEntries(prev, opened.archive.entries)
      return diff.before.size > 0 ? diff : null
    },
    applyArchiveSnapshot(snapshot) {
      const { entries } = live().opened.archive
      for (const [path, bytes] of snapshot) {
        if (bytes === null) entries.delete(path)
        else entries.set(path, bytes)
      }
    },
    addSlideInk(index, raster, fitWidthPx) {
      const slide = slideAt(index)
      const { opened, media } = live()
      const emuPerPx = opened.deck.size.cx / fitWidthPx
      const beforeElements = [...slide.elements]
      const beforeBodyPrefix = slide.bodyPrefix
      const beforeBodySuffix = slide.bodySuffix
      const beforeStructureDirty = !!slide.structureDirty
      const prevEntries = new Map(opened.archive.entries)
      const bytes = decodeBase64(raster.base64)
      const added = addPicture(opened, slide, {
        bytes,
        ext: 'png',
        offset: {
          x: Math.round(raster.xPx * emuPerPx),
          y: Math.round(raster.yPx * emuPerPx),
          cx: Math.max(1, Math.round(raster.wPx * emuPerPx)),
          cy: Math.max(1, Math.round(raster.hPx * emuPerPx)),
        },
        name: `${INK_NAME_PREFIX} ${Date.now()}`,
        descr: raster.payload,
      })
      if (!added) return null
      const diff = diffArchiveEntries(prevEntries, opened.archive.entries)
      renders.delete(index)
      media.invalidateRefs(diff.before.keys())
      return {
        elementId: added.id,
        patch: {
          slideIndex: index,
          before: {
            slideIndex: index,
            elements: beforeElements,
            bodyPrefix: beforeBodyPrefix,
            bodySuffix: beforeBodySuffix,
            structureDirty: beforeStructureDirty,
            entries: diff.before,
          },
          after: {
            slideIndex: index,
            elements: [...slide.elements],
            bodyPrefix: slide.bodyPrefix,
            bodySuffix: slide.bodySuffix,
            structureDirty: !!slide.structureDirty,
            entries: diff.after,
          },
        },
      }
    },
    deleteSlideElements(index, elementIds) {
      const slide = slideAt(index)
      const { opened, media } = live()
      const wanted = new Set(elementIds)
      if (wanted.size === 0) return null
      const targets = slide.elements
        .filter((el) => wanted.has(el.id) && isErasableInkElement(el))
        .map((el) => el.id)
      if (targets.length === 0) return null
      const beforeElements = [...slide.elements]
      const beforeBodyPrefix = slide.bodyPrefix
      const beforeBodySuffix = slide.bodySuffix
      const beforeStructureDirty = !!slide.structureDirty
      const prevEntries = new Map(opened.archive.entries)
      let deleted = 0
      for (const id of targets) {
        if (deleteElement(opened, slide, id)) deleted += 1
      }
      if (deleted === 0) return null
      const diff = diffArchiveEntries(prevEntries, opened.archive.entries)
      renders.delete(index)
      media.invalidateRefs(diff.before.keys())
      return {
        deleted,
        patch: {
          slideIndex: index,
          before: {
            slideIndex: index,
            elements: beforeElements,
            bodyPrefix: beforeBodyPrefix,
            bodySuffix: beforeBodySuffix,
            structureDirty: beforeStructureDirty,
            entries: diff.before,
          },
          after: {
            slideIndex: index,
            elements: [...slide.elements],
            bodyPrefix: slide.bodyPrefix,
            bodySuffix: slide.bodySuffix,
            structureDirty: !!slide.structureDirty,
            entries: diff.after,
          },
        },
      }
    },
    inkElementIds(index) {
      const slide = slideAt(index)
      return slide.elements.filter((el) => isErasableInkElement(el)).map((el) => el.id)
    },
    applyInkSnapshot(snapshot) {
      const slide = slideAt(snapshot.slideIndex)
      const { opened, media } = live()
      slide.elements.splice(0, slide.elements.length, ...snapshot.elements)
      slide.bodyPrefix = snapshot.bodyPrefix
      slide.bodySuffix = snapshot.bodySuffix
      if (snapshot.structureDirty) slide.structureDirty = true
      else delete slide.structureDirty
      for (const [path, bytes] of snapshot.entries) {
        if (bytes === null) opened.archive.entries.delete(path)
        else opened.archive.entries.set(path, bytes)
      }
      renders.delete(snapshot.slideIndex)
      media.invalidateRefs(snapshot.entries.keys())
    },
    saveBytes() {
      return savePptx(live().opened)
    },
    isHidden: (index) => getSlideHidden(slideAt(index)),
    slideText(index) {
      const slide = slideAt(index)
      let text = texts.get(index)
      if (text === undefined) texts.set(index, (text = slideText(slide)))
      return text
    },
    partXml(index) {
      const slide = slideAt(index)
      const { archive } = live().opened
      const notesPath = notesPathForSlide(archive, slide.path)
      return {
        slide: slide.structureDirty ? patchSlideXml(slide) : archive.readText(slide.path),
        notes: notesPath ? archive.readText(notesPath) : null,
      }
    },
    marksAtOpen(index) {
      const slide = slideAt(index)
      const { archive } = live().opened
      const notesPath = notesPathForSlide(archive, slide.path)
      const changed = (path: string | null): boolean =>
        path !== null &&
        markedAtOpen(path) &&
        !sameBytes(openedEntries.get(path), archive.entries.get(path))
      // Ink-only edits leave every non-ink and redacted element untouched on the slide part
      const slideChanged = markedAtOpen(slide.path) && !slideOnlyInkChanged(slide)
      // every notes part that was marked when opened counts, whichever slide points at it now
      let notesChanged = false
      for (const path of openedEntries.keys()) {
        if (/^ppt\/notesSlides\/[^/]+\.xml$/.test(path) && changed(path)) notesChanged = true
      }
      return {
        notesMarked: markedAtOpen(notesPath),
        markedPartChanged: slideChanged || changed(notesPath) || notesChanged,
      }
    },
    dispose() {
      media?.dispose()
      media = null
      opened = null
      openedEntries.clear()
      openedProtected.clear()
      renders.clear()
      texts.clear()
    },
  }
}
