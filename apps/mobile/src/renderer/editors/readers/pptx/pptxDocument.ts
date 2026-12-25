/**
 * The open PowerPoint deck of one reader document: opening, the current slide, the render
 * data and images of the slides some view holds, the remembered position, the notes panel
 * setting, speaker-note editing, and slide freehand ink annotations with unified Undo/Redo.
 * Lives in the EditorDocument closure, so a Workspace that mounts again (after the settings
 * screen) finds the same deck and the same slide.
 *
 * Loaded with a dynamic import from pptxKind.tsx: it pulls in the engine.
 */
import type { RenderSlide } from '@genoffice/pptx-render'
import {
  getReaderState,
  setReaderPosition,
  setReaderSettings,
  type ReaderPosition,
  type ReaderSettings,
} from '@genoffice/mobile-bridge/readers'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { InkRaster } from '../../../../../../slides/src/renderer/ink'
import { openDeck, type PptxDeck, type PptxInkSnapshot } from './deck'
import { loadSlideImages, slideImageUrls, type ImageLoad } from './images'

/**
 * Width the render data is built at, the PC slides app's FIT_WIDTH: one width for every
 * screen keeps the adapter's cache warm and the text layout the same as on the PC.
 * SlideThumb scales the drawing to the width on screen.
 */
export const PPTX_RENDER_WIDTH_PX = 1280

/** Reader settings when none are stored yet (the EPUB reader shares this record). */
export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  fontScale: 1,
  lineHeight: null,
  theme: 'app',
  layout: 'paged',
  notesOpen: false,
}

/** Default wait before a changed slide is written as the reading position. */
export const PPTX_POSITION_DELAY_MS = 1000

/** Pause after typing before a note draft is snapshotted into undo history. */
export const PPTX_UNDO_DELAY_MS = 600

/** Maximum number of undo steps (notes + ink) kept in memory. */
export const PPTX_UNDO_LIMIT = 50

export type PptxStatus = 'opening' | 'ready' | 'failed'

export interface PptxNoteEditOptions {
  /** True while an OS IME (e.g. Hangul) is composing; skips undo checkpointing until ended. */
  readonly composing?: boolean
  /** Force an immediate undo snapshot (e.g. on compositionend, blur, or newline). */
  readonly commitUndo?: boolean
}

export interface PptxDraftFlusher {
  /** Awaits any active IME composition (with timeout) and commits the textarea value. */
  readonly flushAsync: () => Promise<void>
  /** Synchronously reads the textarea value and blurs if composing. */
  readonly flushSync: () => void
}

/** What a view draws for one slide. */
export interface PptxSlideEntry {
  /** null when the slide could not be built */
  readonly slide: RenderSlide | null
  readonly failed: boolean
  /** Decoded images so far; a new map each time one more arrives */
  readonly images: Map<string, HTMLImageElement>
}

export interface PptxController {
  /** performance.now() when opening began (the opening placeholder waits from here) */
  readonly startedAt: number
  status(): PptxStatus
  /** Changes on every state change (for useSyncExternalStore) */
  version(): number
  subscribe(listener: () => void): () => void
  slideCount(): number
  /** Slide height / width */
  aspect(): number
  current(): number
  goTo(index: number): void
  /** The entry of a slide some view holds, or undefined */
  entry(index: number): PptxSlideEntry | undefined
  /**
   * The slides one view (owner) shows now. Slides no view holds any more are released:
   * their render data and image URLs go.
   */
  hold(owner: string, indices: readonly number[]): void
  isHidden(index: number): boolean
  slideText(index: number): string
  slideNotes(index: number): string
  /** Raw XML of the slide part and of its notes part (null when absent or not open), for the AI */
  partXml(index: number): { readonly slide: string | null; readonly notes: string | null }
  /**
   * Notes typed for this slide that are not yet committed, with the notes parts as they were
   * before background recovery wrote the draft into the deck; null when none (for the AI).
   */
  notesDraft(
    index: number,
  ): { readonly text: string; readonly earlierParts: readonly string[] } | null
  /** See `PptxDeck.marksAtOpen`; nothing marked when the deck is not open. */
  marksAtOpen(index: number): { readonly notesMarked: boolean; readonly markedPartChanged: boolean }
  /**
   * Whether the slide's notes are read-only on mobile: they carried a hidden-text mark when
   * opened, and the engine's notes writer would drop it. False when the deck is not open.
   */
  notesLocked(index: number): boolean
  /**
   * Updates speaker notes for the current slide (buffered as draft until committed). Ignored
   * when the current slide's notes are locked (`notesLocked`).
   */
  editNotes(text: string, options?: PptxNoteEditOptions): void
  /** Commits the pending draft into the engine (and optionally pushes an undo entry). */
  commitDraft(recordUndo?: boolean): void
  /** Registers the mounted textarea's IME flusher; returns an unregister callback. */
  registerDraftFlusher(flusher: PptxDraftFlusher | null): () => void
  /** Flushes any active IME composition and commits the pending draft to the engine. */
  flushActiveDraft(): Promise<void>
  /** Adds one freehand ink stroke to the slide and records a unified undo entry. */
  addInkStroke(slideIndex: number, raster: InkRaster): string | null
  /**
   * Erases ink elements from the slide. Calls sharing the same `coalesceKey` (one continuous
   * eraser drag) merge into a single undo step. Returns the number of deleted elements.
   */
  eraseInkElements(slideIndex: number, elementIds: readonly string[], coalesceKey?: string): number
  /**
   * The eraser drag of this key was not meant (a second finger landed): its ink comes back without
   * a redo, and what could be redone before it still can be. False when it is not the last step.
   */
  takeBackErase(coalesceKey: string): boolean
  /** Clears every erasable ink stroke on the slide as one undo step. Returns deleted count. */
  clearSlideInk(slideIndex: number): number
  /** Number of erasable ink strokes currently on the slide. */
  slideInkCount(slideIndex: number): number
  /** Monotonic revision counter bumped on every note or ink change (for save-while-typing checks). */
  editRevision(): number
  canUndo(): boolean
  canRedo(): boolean
  undo(): void
  redo(): void
  /** Serializes the current deck to .pptx bytes (queued so saves and recoveries never overlap). */
  saveBytes(options?: { readonly flushDraft?: boolean }): Promise<Uint8Array>
  notesOpen(): boolean
  setNotesOpen(open: boolean): void
  /** True once after opening failed: the view that sees it shows the toast and goes back */
  takeFailure(): boolean
  /** Writes a pending position now */
  flushPosition(): Promise<void>
  /** Resolves once the deck has finished opening (ready or failed). */
  waitReady(): Promise<PptxStatus>
  /**
   * Builds render data and decoded images for one slide at `widthPx`, passes it to `visitor`,
   * and immediately releases the slide when not held by another view (keeps peak memory bounded).
   */
  withExportSlide<T>(
    index: number,
    widthPx: number,
    visitor: (entry: PptxSlideEntry) => Promise<T>,
  ): Promise<T>
  dispose(): void
}

export interface PptxControllerOptions {
  readonly client: MobileClient
  readonly docKey: string
  readonly base64: string | null
  readonly positionDelayMs?: number
  readonly undoDelayMs?: number
  readonly onNotesChanged?: () => void
  readonly onContentChanged?: () => void
}

type PptxHistoryEntry =
  | {
      readonly kind: 'notes'
      readonly slideIndex: number
      readonly before: ReadonlyMap<string, Uint8Array | null>
      readonly after: ReadonlyMap<string, Uint8Array | null>
    }
  | {
      readonly kind: 'ink'
      readonly slideIndex: number
      readonly before: PptxInkSnapshot
      readonly after: PptxInkSnapshot
      readonly coalesceKey?: string
    }

interface NoteDraft {
  readonly slideIndex: number
  readonly baseText: string
  text: string
  /** Pre-draft archive entry values if background recovery synced an intermediate draft. */
  preDraftBefore?: Map<string, Uint8Array | null>
}

interface LiveEntry {
  slide: RenderSlide | null
  failed: boolean
  images: Map<string, HTMLImageElement>
  load: ImageLoad | null
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Merges consecutive archive entry diffs into one undoable step. */
function mergeBeforeEntries(
  first: ReadonlyMap<string, Uint8Array | null>,
  second: ReadonlyMap<string, Uint8Array | null>,
): Map<string, Uint8Array | null> {
  const merged = new Map(first)
  for (const [path, bytes] of second) {
    if (!merged.has(path)) merged.set(path, bytes)
  }
  return merged
}

function mergeAfterEntries(
  first: ReadonlyMap<string, Uint8Array | null>,
  second: ReadonlyMap<string, Uint8Array | null>,
): Map<string, Uint8Array | null> {
  const merged = new Map(first)
  for (const [path, bytes] of second) merged.set(path, bytes)
  return merged
}

/** The slide to show for a remembered position: by part path, else by index, else the first. */
export function restoredSlideIndex(
  position: ReaderPosition | null | undefined,
  deck: Pick<PptxDeck, 'slideCount' | 'indexOfPath'>,
): number {
  if (!position || position.kind !== 'pptx' || deck.slideCount === 0) return 0
  const byPath = deck.indexOfPath(position.partPath)
  if (byPath >= 0) return byPath
  const index = position.slideIndex
  return Number.isInteger(index) && index >= 0 && index < deck.slideCount ? index : 0
}

export function createPptxController(options: PptxControllerOptions): PptxController {
  const { client, docKey } = options
  const onChanged = options.onContentChanged ?? options.onNotesChanged
  const positionDelayMs = options.positionDelayMs ?? PPTX_POSITION_DELAY_MS
  const undoDelayMs = options.undoDelayMs ?? PPTX_UNDO_DELAY_MS
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const listeners = new Set<() => void>()
  const entries = new Map<number, LiveEntry>()
  const holders = new Map<string, readonly number[]>()
  const undoStack: PptxHistoryEntry[] = []
  const redoStack: PptxHistoryEntry[] = []
  /** What could be redone before the last eraser drag began (`takeBackErase`). */
  let redoBeforeErase: readonly PptxHistoryEntry[] = []

  let base64: string | null = options.base64
  let deck: PptxDeck | null = null
  let status: PptxStatus = 'opening'
  let failurePending = false
  let disposed = false
  let version = 0
  let current = 0
  let notesOpen = DEFAULT_READER_SETTINGS.notesOpen
  let positionTimer: ReturnType<typeof setTimeout> | null = null
  let positionDirty = false
  let writes: Promise<void> = Promise.resolve()
  let serializeQueue: Promise<unknown> = Promise.resolve()
  let draft: NoteDraft | null = null
  let undoTimer: ReturnType<typeof setTimeout> | null = null
  let editRevision = 0
  let activeFlusher: PptxDraftFlusher | null = null

  const notify = () => {
    version += 1
    for (const listener of [...listeners]) listener()
  }

  /** Serializes bridge writes so a later value never lands before an earlier one. */
  const queueWrite = (write: () => Promise<void>): Promise<void> => {
    writes = writes.then(write).catch(() => {
      // A position or setting that did not save is not worth an error on screen.
    })
    return writes
  }

  const writePosition = (): Promise<void> => {
    if (positionTimer) clearTimeout(positionTimer)
    positionTimer = null
    if (!positionDirty || !deck || deck.slideCount === 0) return writes
    positionDirty = false
    const position: ReaderPosition = {
      kind: 'pptx',
      slideIndex: current,
      partPath: deck.slidePath(current),
    }
    return queueWrite(() => setReaderPosition(client, docKey, position))
  }

  const releaseEntry = (index: number) => {
    const entry = entries.get(index)
    if (!entry) return
    entries.delete(index)
    entry.load?.cancel()
    deck?.releaseSlide(index)
  }

  const buildEntry = (index: number, retainedImages?: ReadonlyMap<string, HTMLImageElement>) => {
    if (!deck || entries.has(index)) return
    const entry: LiveEntry = { slide: null, failed: false, images: new Map(), load: null }
    entries.set(index, entry)
    try {
      entry.slide = deck.renderSlide(index, PPTX_RENDER_WIDTH_PX)
    } catch {
      entry.failed = true
      return
    }
    const urls = slideImageUrls(entry.slide)
    if (urls.length === 0) return
    const pendingUrls: string[] = []
    for (const url of urls) {
      const existing = retainedImages?.get(url)
      if (existing) entry.images.set(url, existing)
      else pendingUrls.push(url)
    }
    if (pendingUrls.length === 0) return
    const baseImages = new Map(entry.images)
    entry.load = loadSlideImages(pendingUrls, (images) => {
      if (entries.get(index) !== entry) return
      const merged = new Map(baseImages)
      for (const [url, img] of images) merged.set(url, img)
      entry.images = merged
      notify()
    })
  }

  /** Rebuilds a held slide after an ink change without flashing unchanged slide pictures. */
  const refreshHeldSlide = (index: number) => {
    const prev = entries.get(index)
    if (!prev) return
    const retained = prev.images
    entries.delete(index)
    prev.load?.cancel()
    buildEntry(index, retained)
  }

  /** Builds what the holders need and releases the rest. */
  const syncHeld = () => {
    if (!deck) return
    const wanted = new Set<number>()
    for (const indices of holders.values()) {
      for (const index of indices) {
        if (Number.isInteger(index) && index >= 0 && index < deck.slideCount) wanted.add(index)
      }
    }
    let changed = false
    for (const index of [...entries.keys()]) {
      if (!wanted.has(index)) {
        releaseEntry(index)
        changed = true
      }
    }
    for (const index of wanted) {
      if (!entries.has(index)) {
        buildEntry(index)
        changed = true
      }
    }
    if (changed) notify()
  }

  const open = async () => {
    const encoded = base64
    base64 = null
    const statePromise = getReaderState(client, docKey).catch(() => null)
    let opened: PptxDeck
    try {
      if (encoded === null) throw new Error('pptx bytes are gone')
      let bytes: Uint8Array | null = decodeBase64(encoded)
      const pending = openDeck(bytes)
      // The engine keeps what it needs; this module holds no reference to the input.
      bytes = null
      opened = await pending
    } catch {
      if (disposed) return
      status = 'failed'
      failurePending = true
      notify()
      return
    }
    const state = await statePromise
    if (disposed) {
      opened.dispose()
      return
    }
    deck = opened
    notesOpen = state?.settings?.notesOpen ?? DEFAULT_READER_SETTINGS.notesOpen
    current = restoredSlideIndex(state?.position, opened)
    status = 'ready'
    syncHeld()
    notify()
  }

  const openPromise = open()

  const clearUndoTimer = () => {
    if (undoTimer) {
      clearTimeout(undoTimer)
      undoTimer = null
    }
  }

  const readSlideNotes = (index: number): string => {
    if (draft !== null && draft.slideIndex === index) return draft.text
    return deck ? deck.slideNotes(index) : ''
  }

  const pushUndo = (entry: PptxHistoryEntry) => {
    if (entry.kind === 'ink' && entry.coalesceKey) {
      const top = undoStack[undoStack.length - 1]
      if (
        top &&
        top.kind === 'ink' &&
        top.slideIndex === entry.slideIndex &&
        top.coalesceKey === entry.coalesceKey
      ) {
        undoStack[undoStack.length - 1] = {
          kind: 'ink',
          slideIndex: entry.slideIndex,
          coalesceKey: entry.coalesceKey,
          before: {
            slideIndex: top.slideIndex,
            elements: top.before.elements,
            bodyPrefix: top.before.bodyPrefix,
            bodySuffix: top.before.bodySuffix,
            structureDirty: top.before.structureDirty,
            entries: mergeBeforeEntries(top.before.entries, entry.before.entries),
          },
          after: {
            slideIndex: entry.slideIndex,
            elements: entry.after.elements,
            bodyPrefix: entry.after.bodyPrefix,
            bodySuffix: entry.after.bodySuffix,
            structureDirty: entry.after.structureDirty,
            entries: mergeAfterEntries(top.after.entries, entry.after.entries),
          },
        }
        redoStack.length = 0
        return
      }
      redoBeforeErase = [...redoStack]
    }
    undoStack.push(entry)
    if (undoStack.length > PPTX_UNDO_LIMIT) undoStack.shift()
    redoStack.length = 0
  }

  const commitDraft = (recordUndo = true) => {
    clearUndoTimer()
    if (!draft || !deck) return
    const { slideIndex, text, preDraftBefore } = draft
    draft = null
    if (preDraftBefore) {
      deck.applyArchiveSnapshot(preDraftBefore)
    }
    const patch = deck.editSlideNotes(slideIndex, text)
    if (recordUndo && patch !== null) {
      pushUndo({ kind: 'notes', slideIndex, before: patch.before, after: patch.after })
    }
    notify()
  }

  const flushActiveDraft = async (): Promise<void> => {
    if (activeFlusher) {
      await activeFlusher.flushAsync()
    }
    commitDraft(true)
  }

  const moveToSlide = (index: number) => {
    if (!deck || deck.slideCount === 0) return
    const next = Math.min(Math.max(0, Math.trunc(index)), deck.slideCount - 1)
    if (next === current) return
    current = next
    positionDirty = true
    if (positionTimer) clearTimeout(positionTimer)
    positionTimer = setTimeout(() => void writePosition(), positionDelayMs)
    notify()
  }

  return {
    startedAt,
    status: () => status,
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    slideCount: () => deck?.slideCount ?? 0,
    aspect: () => (deck && deck.size.cx > 0 ? deck.size.cy / deck.size.cx : 9 / 16),
    current: () => current,
    goTo(index) {
      if (!deck || deck.slideCount === 0) return
      const next = Math.min(Math.max(0, Math.trunc(index)), deck.slideCount - 1)
      if (next === current) return
      activeFlusher?.flushSync()
      commitDraft(true)
      moveToSlide(next)
    },
    entry(index) {
      const entry = entries.get(index)
      return entry ? { slide: entry.slide, failed: entry.failed, images: entry.images } : undefined
    },
    hold(owner, indices) {
      if (indices.length === 0) holders.delete(owner)
      else holders.set(owner, [...indices])
      syncHeld()
    },
    isHidden: (index) => (deck ? deck.isHidden(index) : false),
    slideText: (index) => (deck ? deck.slideText(index) : ''),
    slideNotes: readSlideNotes,
    partXml: (index) => (deck ? deck.partXml(index) : { slide: null, notes: null }),
    marksAtOpen: (index) =>
      deck ? deck.marksAtOpen(index) : { notesMarked: false, markedPartChanged: false },
    notesDraft(index) {
      if (draft === null || draft.slideIndex !== index) return null
      const decoder = new TextDecoder()
      const earlierParts: string[] = []
      for (const bytes of draft.preDraftBefore?.values() ?? []) {
        if (bytes) earlierParts.push(decoder.decode(bytes))
      }
      return { text: draft.text, earlierParts }
    },
    notesLocked: (index) => (deck ? deck.marksAtOpen(index).notesMarked : false),
    editNotes(text, editOptions) {
      if (!deck || deck.slideCount === 0 || disposed) return
      if (deck.marksAtOpen(current).notesMarked) return
      const normalized = text.replace(/\r\n?/g, '\n')
      const prev = readSlideNotes(current)
      if (draft === null || draft.slideIndex !== current) {
        if (draft !== null) commitDraft(true)
        draft = { slideIndex: current, baseText: deck.slideNotes(current), text: normalized }
      } else {
        draft.text = normalized
      }
      const changed = normalized !== prev
      if (changed) {
        editRevision += 1
        onChanged?.()
      }
      if (editOptions?.composing) {
        clearUndoTimer()
        if (changed) notify()
        return
      }
      const prevLines = (prev.match(/\n/g) ?? []).length
      const nextLines = (normalized.match(/\n/g) ?? []).length
      if (editOptions?.commitUndo || (changed && nextLines !== prevLines)) {
        commitDraft(true)
        return
      }
      clearUndoTimer()
      if (draft.text !== draft.baseText) {
        undoTimer = setTimeout(() => commitDraft(true), undoDelayMs)
      }
      if (changed) notify()
    },
    commitDraft,
    registerDraftFlusher(flusher) {
      activeFlusher = flusher
      return () => {
        if (activeFlusher === flusher) activeFlusher = null
      }
    },
    flushActiveDraft,
    addInkStroke(slideIndex, raster) {
      if (!deck || disposed || slideIndex < 0 || slideIndex >= deck.slideCount) return null
      activeFlusher?.flushSync()
      commitDraft(true)
      const result = deck.addSlideInk(slideIndex, raster, PPTX_RENDER_WIDTH_PX)
      if (!result) return null
      pushUndo({
        kind: 'ink',
        slideIndex,
        before: result.patch.before,
        after: result.patch.after,
      })
      refreshHeldSlide(slideIndex)
      editRevision += 1
      onChanged?.()
      notify()
      return result.elementId
    },
    eraseInkElements(slideIndex, elementIds, coalesceKey) {
      if (!deck || disposed || slideIndex < 0 || slideIndex >= deck.slideCount) return 0
      if (elementIds.length === 0) return 0
      activeFlusher?.flushSync()
      commitDraft(true)
      const result = deck.deleteSlideElements(slideIndex, elementIds)
      if (!result) return 0
      pushUndo({
        kind: 'ink',
        slideIndex,
        before: result.patch.before,
        after: result.patch.after,
        coalesceKey,
      })
      refreshHeldSlide(slideIndex)
      editRevision += 1
      onChanged?.()
      notify()
      return result.deleted
    },
    takeBackErase(coalesceKey) {
      const top = undoStack[undoStack.length - 1]
      if (!deck || disposed || top?.kind !== 'ink' || top.coalesceKey !== coalesceKey) return false
      undoStack.pop()
      redoStack.splice(0, redoStack.length, ...redoBeforeErase)
      deck.applyInkSnapshot(top.before)
      refreshHeldSlide(top.slideIndex)
      editRevision += 1
      onChanged?.()
      notify()
      return true
    },
    clearSlideInk(slideIndex) {
      if (!deck || disposed || slideIndex < 0 || slideIndex >= deck.slideCount) return 0
      const ids = deck.inkElementIds(slideIndex)
      if (ids.length === 0) return 0
      activeFlusher?.flushSync()
      commitDraft(true)
      const result = deck.deleteSlideElements(slideIndex, ids)
      if (!result) return 0
      pushUndo({
        kind: 'ink',
        slideIndex,
        before: result.patch.before,
        after: result.patch.after,
      })
      refreshHeldSlide(slideIndex)
      editRevision += 1
      onChanged?.()
      notify()
      return result.deleted
    },
    slideInkCount(slideIndex) {
      if (!deck || disposed || slideIndex < 0 || slideIndex >= deck.slideCount) return 0
      return deck.inkElementIds(slideIndex).length
    },
    editRevision: () => editRevision,
    canUndo: () => undoStack.length > 0 || (draft !== null && draft.text !== draft.baseText),
    canRedo: () => redoStack.length > 0,
    undo() {
      if (!deck || disposed) return
      activeFlusher?.flushSync()
      commitDraft(true)
      const entry = undoStack.pop()
      if (!entry) return
      if (entry.kind === 'notes') {
        deck.applyArchiveSnapshot(entry.before)
      } else {
        deck.applyInkSnapshot(entry.before)
        refreshHeldSlide(entry.slideIndex)
      }
      redoStack.push(entry)
      editRevision += 1
      onChanged?.()
      if (current !== entry.slideIndex) moveToSlide(entry.slideIndex)
      else notify()
    },
    redo() {
      if (!deck || disposed) return
      activeFlusher?.flushSync()
      commitDraft(true)
      const entry = redoStack.pop()
      if (!entry) return
      if (entry.kind === 'notes') {
        deck.applyArchiveSnapshot(entry.after)
      } else {
        deck.applyInkSnapshot(entry.after)
        refreshHeldSlide(entry.slideIndex)
      }
      undoStack.push(entry)
      editRevision += 1
      onChanged?.()
      if (current !== entry.slideIndex) moveToSlide(entry.slideIndex)
      else notify()
    },
    saveBytes(saveOptions) {
      const task = serializeQueue
        .catch(() => {})
        .then(async () => {
          await openPromise
          if (!deck || disposed) throw new Error('pptx deck is not ready')
          if (saveOptions?.flushDraft !== false) {
            await flushActiveDraft()
          } else if (draft !== null) {
            // Sync draft bytes into the archive for background recovery without stealing focus or breaking undo grouping
            if (deck.slideNotes(draft.slideIndex) !== draft.text) {
              const patch = deck.editSlideNotes(draft.slideIndex, draft.text)
              if (patch) {
                draft.preDraftBefore ??= new Map()
                for (const [path, bytes] of patch.before) {
                  if (!draft.preDraftBefore.has(path)) draft.preDraftBefore.set(path, bytes)
                }
              }
            }
          }
          return deck.saveBytes()
        })
      serializeQueue = task
      return task
    },
    notesOpen: () => notesOpen,
    setNotesOpen(open) {
      if (open === notesOpen) return
      notesOpen = open
      notify()
      // Keep the other reader settings as stored (the EPUB reader shares the record).
      void queueWrite(async () => {
        const state = await getReaderState(client, docKey).catch(() => null)
        const base = state?.settings ?? DEFAULT_READER_SETTINGS
        await setReaderSettings(client, { ...base, notesOpen: open })
      })
    },
    takeFailure() {
      if (!failurePending) return false
      failurePending = false
      return true
    },
    flushPosition: writePosition,
    async waitReady() {
      await openPromise
      return status
    },
    async withExportSlide(index, widthPx, visitor) {
      await openPromise
      if (!deck || disposed) {
        return visitor({ slide: null, failed: true, images: new Map() })
      }
      const alreadyHeld = [...holders.values()].some((list) => list.includes(index))
      let slide: RenderSlide | null = null
      let failed = false
      let images = new Map<string, HTMLImageElement>()
      let load: ImageLoad | null = null
      try {
        slide = deck.renderSlide(index, widthPx)
        const urls = slideImageUrls(slide)
        if (urls.length > 0) {
          images = await new Promise<Map<string, HTMLImageElement>>((resolve) => {
            let latest = new Map<string, HTMLImageElement>()
            let settled = false
            const finish = (finalMap?: Map<string, HTMLImageElement>) => {
              if (settled) return
              settled = true
              clearTimeout(timer)
              resolve(finalMap ?? latest)
            }
            const timer = setTimeout(() => finish(), 3000)
            load = loadSlideImages(
              urls,
              (map) => {
                latest = map
              },
              (finalMap) => finish(finalMap),
            )
          })
        }
      } catch {
        failed = true
      }
      try {
        return await visitor({ slide, failed, images })
      } finally {
        ;(load as ImageLoad | null)?.cancel()
        if (!alreadyHeld && !disposed) {
          deck?.releaseSlide(index)
        }
      }
    },
    dispose() {
      if (disposed) return
      clearUndoTimer()
      activeFlusher = null
      draft = null
      undoStack.length = 0
      redoStack.length = 0
      void writePosition()
      disposed = true
      base64 = null
      for (const index of [...entries.keys()]) releaseEntry(index)
      holders.clear()
      deck?.dispose()
      deck = null
      listeners.clear()
    },
  }
}
