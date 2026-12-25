// The annotation feature (spec 3.2, 3.4, S6) behind the handwriting bar's [Text highlighter].
// While the tool is on, pressing it again opens its window (HighlighterPanel.tsx, shown in the
// bar's window) with the pen slots, [Memo] and the chosen slot's type and color: a
// drag over text paints the chosen pen slot (paintPlan.ts: never removes, recolors a
// touched mark of the same type whole, adds only what no mark of that type covers), a
// drag on a page with almost no text paints a box (areaHighlight.ts), and [Memo] places
// one sticky note. While editing with no tool or the highlighter on, a tap on a markup
// opens its edit strip right beside it (spec 3.3, MarkupStrip.tsx: recolor, memo,
// delete; a linked memo goes with the markup). Notes open with replies, edits and
// deletes. While viewing, a tap on a pin or a markup with a linked memo shows the memo
// read-only with [Edit], which enters edit mode and leaves the memo open to change
// (spec 3.5); a tap on a plain markup is an ordinary tap. The long-press menu (spec
// 3.4) paints [Highlight] [Underline] and, behind [More], [Strikethrough] [Squiggly] in
// the color of the slot last chosen for that type (penSlots.colorForKind) by the same
// overlap rules, and [Memo] puts a linked memo on the selected text (noteLink.ts).
// While viewing an editable document, [Highlight] [Underline] [Memo] switch to edit
// mode first and then do their work once, if editing turns on soon enough
// (PENDING_VIEW_ACTION_MS); when it does not, a short notice says so. Every change
// goes through the PC op registry (`services.dispatch`) and only while editing. What is
// locked in the file (isLockedAnnot) can be read and answered, never changed or deleted.
//
// The memo windows (spec 3.6) are small, undimmed sheets above the keyboard, so the
// marked text stays in view. The author name is asked inside the window until one is
// remembered on the device; after that one line says "Saved as <name>" with [Change].
//
// [More] holds the annotation list (spec 3.7, AnnotListSheet.tsx) while viewing and
// editing: a row closes the sheet, scrolls to its place and marks it for
// ANNOT_LIST_FLASH_MS; while editing a row's [Delete] removes it (a pair goes whole).
import { Button, iconPx } from '../../../../ds'
import './annot.css'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { pdfRectToCss, quadToRect } from '../../../../../../../pdf/src/renderer/annotations'
import {
  findThreadRoot,
  flattenThread,
  type NoteThreadItem,
} from '../../../../../../../pdf/src/renderer/note-threads'
import type { MarkupInput, MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import { sameColor, type Rgb } from '../../../../../../../pdf/src/renderer/selection-colors'
import { Sheet } from '../../../../components/Sheet'
import type { Op, PdfFeatureChrome, PdfFeatureContext } from '../../edit/types'
import type { PdfSelectedText, PdfSelectionAction } from '../../view/textSelectionModel'
import {
  AnnotPageLayer,
  type AnnotPreview,
  type PaintStroke,
  type PlaceInStage,
} from './AnnotPageLayer'
import { ANNOT_LIST_FLASH_MS, AnnotListSheet } from './AnnotListSheet'
import { annotListDeleteOps, type AnnotListRow } from './annotList'
import { areaHighlightInput, areaKindNotice } from './areaHighlight'
import { shownAuthor } from './authorName'
import { createAnnotCatalog, readSubjects } from './catalog'
import { HighlighterPanel } from './HighlighterPanel'
import { IconAnnotEdit, IconAnnotList } from './icons'
import { MarkupStrip, type StripAnchor } from './MarkupStrip'
import {
  deleteMarkupOps,
  isLockedMarkup,
  liveSavedMarkups,
  markupAt,
  markupColorOf,
  markupPageOf,
  paintOps,
  savedOf,
  touchesLocked,
  type MarkupMatch,
  type MarkupWorld,
} from './markupOps'
import {
  findNoteLinks,
  lastLineQuad,
  linkedDeleteOps,
  markupKey,
  linkedNoteOps,
  noteAnchorFor,
  NOTE_LINK_HIGHLIGHT,
  type NoteLink,
} from './noteLink'
import { newNoteOp, noteDeleteOps, noteEditOps, pageThreads, replyOp } from './noteOps'
import { overlapPaintOps, planOverlapPaint } from './paintPlan'
import { colorForKind, rememberSlotChoice, type PenSlot } from './penSlots'
import {
  loadAreaKindNoticeShown,
  loadAuthor,
  loadLastSlotByKind,
  loadPenSlots,
  loadSelectedPenSlot,
  saveAreaKindNoticeShown,
  saveAuthor,
  saveLastSlotByKind,
  savePenSlots,
  saveSelectedPenSlot,
} from './prefs'

/**
 * How long (ms) a view-mode action waits for edit mode after asking for it; later, it
 * is dropped rather than done out of the blue. Tunable.
 */
export const PENDING_VIEW_ACTION_MS = 1500

interface MarkupSelection {
  readonly pageIndex: number
  readonly quads: number[][]
}

/** What a long-press menu entry does to the selected text. */
type SelectionWork = MarkupType | 'memo'

/** A new memo's place; `quads` makes it a memo linked to that selected text. */
interface NoteDraft {
  readonly pageIndex: number
  readonly at: [number, number]
  readonly quads?: number[][]
  /** The markup it is written on (`markupKey`) */
  readonly memoOf?: string
}

/** The paint being dragged: its page and stroke. */
interface Dragged {
  readonly pageIndex: number
  readonly stroke: PaintStroke
}

/** The tapped markup with its edit strip's place. */
interface StripTarget {
  readonly match: MarkupMatch
  readonly anchor: StripAnchor
}

const areaQuad = ([x1, y1, x2, y2]: readonly number[]): number[] => {
  const lo = Math.min(x1!, x2!)
  const hi = Math.max(x1!, x2!)
  const bottom = Math.min(y1!, y2!)
  const top = Math.max(y1!, y2!)
  return [lo, top, hi, top, lo, bottom, hi, bottom]
}

const quadsOf = (m: MarkupMatch): number[][] => ('pending' in m ? m.pending.quads : m.saved.quads)

const sameMarkup = (a: MarkupMatch, b: MarkupMatch): boolean =>
  'pending' in a
    ? 'pending' in b && a.pending.id === b.pending.id
    : 'saved' in b && a.saved.objNum === b.saved.objNum

/** The bounds of a markup's quads, PDF user space [x1, y1, x2, y2]. */
function boundsOf(m: MarkupMatch): [number, number, number, number] {
  const rects = quadsOf(m).map((q) => quadToRect([...q]))
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ]
}

export function useAnnotFeature(ctx: PdfFeatureContext): PdfFeatureChrome {
  const { model, editing, toolActive, activeTool, services, t, edits } = ctx
  const [version, bump] = useReducer((n: number) => n + 1, 0)
  const catalog = useMemo(() => createAnnotCatalog(model, bump), [model])
  const [memoArmed, setMemoArmed] = useState(false)
  const [slots, setSlots] = useState<PenSlot[]>(loadPenSlots)
  const [selectedSlot, setSelectedSlot] = useState(loadSelectedPenSlot)
  const [lastByKind, setLastByKind] = useState(loadLastSlotByKind)
  const [dragged, setDragged] = useState<Dragged | null>(null)
  const [strip, setStrip] = useState<StripTarget | null>(null)
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null)
  const [thread, setThread] = useState<{ pageIndex: number; rootKey: string } | null>(null)
  const [savedAuthor, setSavedAuthor] = useState(loadAuthor)
  const [author, setAuthor] = useState(savedAuthor)
  // the name field is open: no name remembered yet, or [Change] was pressed
  const [changingAuthor, setChangingAuthor] = useState(false)
  const [text, setText] = useState('')
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [editingItem, setEditingItem] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(false)
  // the place a list row led to, marked briefly (n: a new mark restarts its time)
  const [flash, setFlash] = useState<{
    pageIndex: number
    rect: [number, number, number, number]
    n: number
  } | null>(null)
  const viewerRef = useRef(ctx.viewer)
  viewerRef.current = ctx.viewer

  const editingRef = useRef(editing)
  editingRef.current = editing
  // the memo [Edit] asked to change while viewing: opened once editing is on
  const pendingEditThread = useRef<{ pageIndex: number; rootKey: string } | null>(null)
  // a view-mode long-press entry, captured with its selection before the switch to edit
  // clears the selection: done once when editing is on
  const pendingSelectionWork = useRef<{ work: SelectionWork; sel: MarkupSelection } | null>(null)
  const doSelectionWorkRef = useRef<(work: SelectionWork, sel: MarkupSelection) => void>(() => {})
  // drops both pending view actions when edit mode is slow to come (or never comes)
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clearPending = useCallback(() => {
    if (pendingTimer.current !== null) clearTimeout(pendingTimer.current)
    pendingTimer.current = null
    pendingEditThread.current = null
    pendingSelectionWork.current = null
  }, [])
  // a long-press entry dropped by the wait (not by a reload or a newer action) is told:
  // the press did nothing, so the reader knows to press again
  const tellDropRef = useRef<() => void>(() => {})
  tellDropRef.current = () => services.showToast(t('pdfAnnotViewActionDropped'))
  const armPending = (kind: 'selection' | 'thread') => {
    if (pendingTimer.current !== null) clearTimeout(pendingTimer.current)
    pendingTimer.current = setTimeout(() => {
      const dropsSelectionWork = kind === 'selection' && pendingSelectionWork.current !== null
      clearPending()
      if (dropsSelectionWork) tellDropRef.current()
    }, PENDING_VIEW_ACTION_MS)
  }
  useEffect(() => clearPending, [clearPending])
  // "this page is all but empty of text: boxes" is said once per opened document
  const areaNoticeShown = useRef(false)

  // /T of every new markup and note: the device's memo name, else the PC default
  useEffect(() => {
    if (savedAuthor) services.setRequestExtras({ annotationAuthor: savedAuthor })
  }, [savedAuthor, services])

  // the tool going off ends its drag, window and memo placing; leaving edit closes the editors
  useEffect(() => {
    if (toolActive) return
    setDragged(null)
    setMemoArmed(false)
    catalog.dropRuns()
  }, [toolActive, catalog])
  useEffect(() => {
    if (!editing) {
      setStrip(null)
      setNoteDraft(null)
      setEditingItem(null)
      return
    }
    const pending = pendingEditThread.current
    const work = pendingSelectionWork.current
    clearPending()
    if (pending) setThread(pending)
    if (work) doSelectionWorkRef.current(work.work, work.sel)
  }, [editing, clearPending])
  // the strip belongs to the no-tool and highlighter states only
  useEffect(() => {
    if (activeTool !== null && activeTool !== 'highlighter') setStrip(null)
  }, [activeTool])
  // a reloaded document (after a save) has new annotations and object numbers
  useEffect(() => {
    setDragged(null)
    setStrip(null)
    setThread(null)
    clearPending()
  }, [model, clearPending])

  const world = useCallback(
    (): MarkupWorld => ({
      edits: services.getEdits(),
      saved: (pageIndex) => catalog.saved(pageIndex)?.markups ?? [],
    }),
    [services, catalog],
  )

  const dispatch = useCallback(
    (ops: Op[]): boolean => {
      if (!editingRef.current || ops.length === 0) return false
      if (touchesLocked(ops)) {
        services.showToast(t('pdfAnnotLocked'))
        return false
      }
      const plan = services.dispatch(ops)
      if (plan.failures.length > 0) {
        services.showToast({ message: t('pdfAnnotFailed'), tone: 'error' })
        return false
      }
      return true
    },
    [services, t],
  )

  /** Recolor and add in one step, carrying saved markups' /Subj over (PC paintMarkups). */
  const paint = useCallback(
    async (color: Rgb, recolor: readonly MarkupMatch[], add: Parameters<typeof paintOps>[2]) => {
      const source = services.getModel()
      const saved = savedOf(recolor)
      const subjects =
        saved.length > 0
          ? await readSubjects(source.originalBytes, saved)
          : new Map<number, string>()
      if (source !== services.getModel()) return
      dispatch(paintOps(color, recolor, add, subjects))
    },
    [dispatch, services],
  )

  const showAreaNotice = useCallback(() => {
    if (areaNoticeShown.current) return
    areaNoticeShown.current = true
    services.showToast(t('pdfAnnotAreaNotice'))
  }, [services, t])

  const slotRef = useRef<PenSlot | undefined>(undefined)
  slotRef.current = slots[selectedSlot]

  /** Paint a finished drag with the chosen slot (spec 3.2), then drop the preview. */
  const paintStroke = useCallback(
    async (pageIndex: number, stroke: PaintStroke) => {
      const slot = slotRef.current
      try {
        if (!editingRef.current || !slot) return
        await catalog.ensureSaved(pageIndex)
        if (!editingRef.current || services.getModel() !== model) return
        if (stroke.kind === 'area') {
          const box = areaHighlightInput(pageIndex, stroke.rect, slot.color)
          if (!box) return
          if (areaKindNotice(slot.kind) && !loadAreaKindNoticeShown()) {
            saveAreaKindNoticeShown()
            services.showToast(t('pdfAnnotAreaKindNotice'))
          }
          const plan = planOverlapPaint(world(), {
            pageIndex,
            quads: box.quads,
            type: 'highlight',
            color: slot.color,
          })
          await paintPlanned(plan, slot.color)
          return
        }
        const plan = planOverlapPaint(world(), {
          pageIndex,
          quads: stroke.quads,
          type: slot.kind,
          color: slot.color,
        })
        await paintPlanned(plan, slot.color)
      } finally {
        setDragged((d) => (d?.pageIndex === pageIndex ? null : d))
      }
    },
    // paintPlanned reads only stable refs and callbacks
    [catalog, services, model, world, t], // eslint-disable-line react-hooks/exhaustive-deps
  )

  /** One dispatch for a plan, with the /Subj of saved marks it recolors. */
  const paintPlanned = async (plan: ReturnType<typeof planOverlapPaint>, color: Rgb) => {
    const source = services.getModel()
    const subjects =
      plan.savedNeedingSubjects.length > 0
        ? await readSubjects(source.originalBytes, plan.savedNeedingSubjects)
        : new Map<number, string>()
    if (source !== services.getModel()) return
    const ops = overlapPaintOps(plan, color, subjects)
    if (ops.length > 0) dispatch(ops)
  }

  /**
   * A long-press menu type entry (spec 3.4): the color of the slot last chosen for
   * that type, by the overlap rules (never removes; a touched mark of the type is
   * recolored whole; only uncovered text gets a new mark).
   */
  const paintSelection = async (type: MarkupType, sel: MarkupSelection) => {
    if (!editingRef.current || !sel.quads.length) return
    await catalog.ensureSaved(sel.pageIndex)
    if (!editingRef.current || services.getModel() !== model) return
    const color = colorForKind(type, slots, lastByKind)
    const plan = planOverlapPaint(world(), {
      pageIndex: sel.pageIndex,
      quads: sel.quads,
      type,
      color,
    })
    await paintPlanned(plan, color)
  }

  /** The memo windows start empty, with the remembered name (asked when there is none). */
  const resetComposer = () => {
    setText('')
    setEditingItem(null)
    setAuthor(savedAuthor)
    setChangingAuthor(false)
  }
  const resetComposerRef = useRef(resetComposer)
  resetComposerRef.current = resetComposer

  /** A linked memo's place: right of the text on the last line, in the page margin. */
  const linkedAnchor = async (
    pageIndex: number,
    quads: readonly number[][],
  ): Promise<[number, number] | null> => {
    const last = lastLineQuad(quads)
    if (!last) return null
    const runs = await catalog.ensureRuns(pageIndex)
    return noteAnchorFor(last, ctx.pageGeom(pageIndex), runs)
  }

  /** The long-press menu's [Memo]: the new-memo window, then a memo linked to the text. */
  const startLinkedMemo = async (sel: MarkupSelection) => {
    if (!editingRef.current || !lastLineQuad(sel.quads)) return
    // the saved markups decide whether the memo's light highlight is needed
    await catalog.ensureSaved(sel.pageIndex)
    const at = await linkedAnchor(sel.pageIndex, sel.quads)
    if (!editingRef.current || services.getModel() !== model || !at) return
    resetComposer()
    setNoteDraft({ pageIndex: sel.pageIndex, at, quads: sel.quads })
  }

  const doSelectionWork = (work: SelectionWork, sel: MarkupSelection) => {
    if (work === 'memo') void startLinkedMemo(sel)
    else void paintSelection(work, sel)
  }
  doSelectionWorkRef.current = doSelectionWork

  const selectionAction = (id: string, label: string, work: SelectionWork, more = false) => ({
    id,
    label,
    ...(more ? { more } : {}),
    run: (sel: PdfSelectedText) => doSelectionWork(work, sel),
  })

  /** While viewing: remember the work with its selection, then switch to edit (done there). */
  const viewSelectionAction = (
    id: string,
    label: string,
    work: SelectionWork,
  ): PdfSelectionAction => ({
    id,
    label,
    run: (sel) => {
      if (!sel.quads.length) return
      pendingSelectionWork.current = {
        work,
        sel: { pageIndex: sel.pageIndex, quads: sel.quads.map((q) => [...q]) },
      }
      armPending('selection')
      ctx.enterEdit()
    },
  })

  const ensureSaved = useCallback((i: number) => void catalog.ensureSaved(i), [catalog])
  const ensureRuns = useCallback((i: number) => void catalog.ensureRuns(i), [catalog])

  const onPaintMove = useCallback(
    (pageIndex: number, stroke: PaintStroke | null) => {
      if (stroke?.kind === 'area') showAreaNotice()
      setDragged(stroke ? { pageIndex, stroke } : null)
    },
    [showAreaNotice],
  )

  const onPaintEnd = useCallback(
    (pageIndex: number, stroke: PaintStroke) => {
      setDragged({ pageIndex, stroke })
      void paintStroke(pageIndex, stroke)
    },
    [paintStroke],
  )

  /** The memo linked to a markup (noteLink.ts), from the current edits and saved notes. */
  const linkOf = useCallback(
    (match: MarkupMatch): NoteLink | null => {
      const pageIndex = markupPageOf(match)
      const w = world()
      const markups: MarkupMatch[] = [
        ...w.edits.markups.filter((m) => m.pageIndex === pageIndex).map((m) => ({ pending: m })),
        ...liveSavedMarkups(w, pageIndex).map((a) => ({ saved: a })),
      ]
      const roots = pageThreads(w.edits, pageIndex, catalog.saved(pageIndex)?.notes ?? [])
      return findNoteLinks(markups, roots).find((l) => sameMarkup(l.markup, match)) ?? null
    },
    [world, catalog],
  )

  /** Open the strip beside a markup; false when its place on screen is unknown. */
  const openStrip = useCallback((match: MarkupMatch, place: PlaceInStage): boolean => {
    const anchor = place(boundsOf(match))
    if (!anchor) return false
    setStrip({ match, anchor })
    return true
  }, [])

  const onTap = useCallback(
    (
      pageIndex: number,
      at: [number, number],
      slack: number,
      sparse: boolean,
      place: PlaceInStage,
    ) => {
      const hit = markupAt(world(), pageIndex, at[0], at[1], slack)
      if (hit) {
        openStrip(hit, place)
        return
      }
      if (sparse) showAreaNotice()
    },
    [world, showAreaNotice, openStrip],
  )

  // no tool on: editing opens a markup's strip; viewing opens only a linked memo
  const onQuietTap = useCallback(
    (pageIndex: number, at: [number, number], slack: number, place: PlaceInStage): boolean => {
      const hit = markupAt(world(), pageIndex, at[0], at[1], slack)
      if (!hit) return false
      if (editingRef.current) return openStrip(hit, place)
      const link = linkOf(hit)
      if (!link) return false
      resetComposerRef.current()
      setThread({ pageIndex, rootKey: link.note.key })
      return true
    },
    [world, openStrip, linkOf],
  )

  // [Memo] places one note where the press was (no link), then the tool paints again
  const onNoteAt = useCallback((pageIndex: number, at: [number, number]) => {
    setMemoArmed(false)
    resetComposerRef.current()
    setNoteDraft({ pageIndex, at })
  }, [])

  const onOpenThread = useCallback((pageIndex: number, rootKey: string) => {
    resetComposerRef.current()
    setThread({ pageIndex, rootKey })
  }, [])

  /**
   * The name a new comment is written with: the open name field's value (remembered on
   * the device when not empty; empty leaves the PC default and asks again next time),
   * else the remembered name.
   */
  const rememberAuthor = (): string => {
    if (savedAuthor && !changingAuthor) return savedAuthor
    const trimmed = author.trim()
    if (trimmed) {
      saveAuthor(trimmed)
      setSavedAuthor(trimmed)
      setChangingAuthor(false)
    }
    return trimmed
  }

  const addNote = () => {
    const draft = noteDraft
    const contents = text.trim()
    if (!draft || !contents) return
    const name = rememberAuthor()
    const ok = dispatch(
      draft.quads
        ? // a memo on selected text: its light highlight and the memo in one step
          linkedNoteOps({
            world: world(),
            pageIndex: draft.pageIndex,
            quads: draft.quads,
            noteId: services.newId(),
            contents,
            author: name,
            now: Date.now(),
            page: ctx.pageGeom(draft.pageIndex),
            runs: catalog.runs(draft.pageIndex) ?? [],
          })
        : [
            newNoteOp({
              id: services.newId(),
              pageIndex: draft.pageIndex,
              at: draft.at,
              contents,
              author: name,
              now: Date.now(),
              ...(draft.memoOf ? { memoOf: draft.memoOf } : {}),
            }),
          ],
    )
    if (!ok) return
    setNoteDraft(null)
    setText('')
  }

  // the open thread, rebuilt from the current edits and saved notes
  const threadRoot = useMemo((): NoteThreadItem | null => {
    if (!thread) return null
    const roots = pageThreads(edits, thread.pageIndex, catalog.saved(thread.pageIndex)?.notes ?? [])
    return findThreadRoot(roots, thread.rootKey)
    // version: the saved notes of the page arrived
  }, [thread, edits, catalog, version]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (thread && !threadRoot && catalog.saved(thread.pageIndex)) setThread(null)
  }, [thread, threadRoot, catalog])

  const submitThread = () => {
    if (!thread || !threadRoot) return
    const contents = text.trim()
    if (!contents) return
    if (editingItem) {
      const item = flattenThread(threadRoot)
        .map(({ item: it }) => it)
        .find((it) => it.key === editingItem)
      const ops = item ? noteEditOps(item, contents) : null
      if (ops && !dispatch(ops)) return
      setEditingItem(null)
      setText('')
      return
    }
    const name = rememberAuthor()
    if (
      dispatch([
        replyOp({
          pageIndex: thread.pageIndex,
          root: threadRoot,
          contents,
          author: name,
          now: Date.now(),
        }),
      ])
    )
      setText('')
  }

  const deleteItem = (item: NoteThreadItem) => {
    const deleted = dispatch(noteDeleteOps(item))
    if (deleted && threadRoot && item.key === threadRoot.key) setThread(null)
  }

  // ── the text highlighter's window (the bar shows it when the tool is pressed again) ──
  const pressSlot = (index: number) => {
    if (index === selectedSlot) return
    setSelectedSlot(index)
    saveSelectedPenSlot(index)
    const last = rememberSlotChoice(lastByKind, slots, index)
    setLastByKind(last)
    saveLastSlotByKind(last)
  }

  const changeSlot = (index: number, slot: PenSlot) => {
    const next = slots.map((s, i) => (i === index ? slot : s))
    setSlots(next)
    savePenSlots(next)
    const last = rememberSlotChoice(lastByKind, next, index)
    setLastByKind(last)
    saveLastSlotByKind(last)
  }

  const barOn = editing && toolActive
  const panel = barOn ? (
    <HighlighterPanel
      t={t}
      slots={slots}
      selected={selectedSlot}
      memoArmed={memoArmed}
      onSlotPress={pressSlot}
      onSlotChange={changeSlot}
      onMemoPress={() => setMemoArmed((on) => !on)}
    />
  ) : undefined

  const slot = slots[selectedSlot]
  // the bar's [Text highlighter] picture shows the slot it writes with
  const { showTextHighlighter } = ctx.ink
  useEffect(() => {
    if (slot) showTextHighlighter({ kind: slot.kind, color: slot.color })
  }, [slot, showTextHighlighter])
  const previewOf = (pageIndex: number): AnnotPreview | null => {
    // the light highlight a new linked memo adds (only where nothing marks the text yet),
    // shown while its window is open so the chosen text stays marked
    if (noteDraft?.quads && noteDraft.pageIndex === pageIndex && editing) {
      const add = linkedNoteOps({
        world: world(),
        pageIndex,
        quads: noteDraft.quads,
        noteId: 'preview',
        contents: '',
        author: '',
        now: 0,
        page: ctx.pageGeom(pageIndex),
      }).find((op) => op.op === 'addMarkup')
      return add
        ? {
            type: 'highlight',
            color: NOTE_LINK_HIGHLIGHT,
            quads: (add.markup as MarkupInput).quads,
          }
        : null
    }
    if (!dragged || dragged.pageIndex !== pageIndex || !slot) return null
    return dragged.stroke.kind === 'area'
      ? { type: 'highlight', color: slot.color, quads: [areaQuad(dragged.stroke.rect)] }
      : { type: slot.kind, color: slot.color, quads: dragged.stroke.quads }
  }

  const stripLink = strip ? linkOf(strip.match) : null
  const stripAuthor =
    strip && 'saved' in strip.match
      ? (catalog.authors(strip.match.saved.pageIndex)?.get(strip.match.saved.objNum) ?? null)
      : null
  const stripNode = strip && editing && (
    <MarkupStrip
      t={t}
      anchor={strip.anchor}
      color={markupColorOf(strip.match)}
      author={stripAuthor}
      linked={stripLink !== null}
      locked={isLockedMarkup(strip.match)}
      onClose={() => setStrip(null)}
      onPick={(color) => {
        const target = strip.match
        setStrip(null)
        if (sameColor(markupColorOf(target), color)) return
        void paint(color, [target], [])
      }}
      onMemo={() => {
        const target = strip.match
        setStrip(null)
        const pageIndex = markupPageOf(target)
        if (stripLink) {
          onOpenThread(pageIndex, stripLink.note.key)
          return
        }
        // a memo right of the markup's last line, linked to it (the markup is already there)
        void (async () => {
          const at = await linkedAnchor(pageIndex, quadsOf(target))
          if (!editingRef.current || services.getModel() !== model || !at) return
          resetComposer()
          setNoteDraft({ pageIndex, at, memoOf: markupKey(target) })
        })()
      }}
      onDelete={() => {
        const target = strip.match
        setStrip(null)
        dispatch(stripLink ? linkedDeleteOps(stripLink) : deleteMarkupOps(target))
      }}
    />
  )

  // the name: a field while none is remembered (or [Change] was pressed), else one line
  const nameOpen = !savedAuthor || changingAuthor
  const authorField = nameOpen && (
    <input
      className="mobile-input"
      value={author}
      onChange={(event) => setAuthor(event.target.value)}
      aria-label={t('pdfAnnotAuthorPrompt')}
      placeholder={t('pdfAnnotAuthorPrompt')}
      autoComplete="name"
      data-testid="pdf-annot-author"
    />
  )
  const authorLine = !nameOpen && (
    <p className="m-pdf-annot-author-line" data-testid="pdf-annot-author-line">
      <span className="m-pdf-annot-author-name">{t('pdfAnnotSavedAs', { name: savedAuthor })}</span>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        className="m-pdf-annot-author-change"
        data-testid="pdf-annot-author-change"
        onClick={() => {
          setAuthor(savedAuthor)
          setChangingAuthor(true)
        }}
      >
        {t('pdfAnnotChangeAuthor')}
      </button>
    </p>
  )

  // the text field takes the focus when a memo window opens, without scrolling anything
  const noteOpen = noteDraft !== null && editing
  useEffect(() => {
    if (noteOpen) textRef.current?.focus({ preventScroll: true })
  }, [noteOpen, noteDraft])

  const noteSheetNode = (
    <Sheet
      open={noteOpen}
      title={t('memoTitle')}
      closeLabel={t('cancel')}
      onClose={() => setNoteDraft(null)}
      initialDetent="auto"
      testId="pdf-annot-note-sheet"
    >
      <div className="m-pdf-annot-sheet m-pdf-annot-memo">
        {authorField}
        <textarea
          ref={textRef}
          className="mobile-input m-pdf-annot-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label={t('memoPlaceholder')}
          placeholder={t('memoPlaceholder')}
          rows={2}
          data-testid="pdf-annot-note-text"
        />
        <div className="m-pdf-annot-memo-foot">
          {authorLine}
          <Button
            type="button"
            variant="primary"
            disabled={!text.trim()}
            onClick={addNote}
            data-testid="pdf-annot-note-add"
          >
            {t('pdfAnnotAddNote')}
          </Button>
        </div>
      </div>
    </Sheet>
  )

  const threadItems = threadRoot ? flattenThread(threadRoot) : []
  const threadSheetNode = (
    <Sheet
      open={threadRoot !== null}
      title={t('memoTitle')}
      closeLabel={t('cancel')}
      onClose={() => {
        setThread(null)
        setEditingItem(null)
      }}
      initialDetent="auto"
      testId="pdf-annot-thread-sheet"
    >
      <div className="m-pdf-annot-sheet m-pdf-annot-memo">
        <ul className="m-pdf-annot-thread">
          {threadItems.map(({ item, depth }) => {
            const who = shownAuthor(item.author)
            const when = item.timeMs !== null ? new Date(item.timeMs).toLocaleDateString() : null
            const meta = [who, when].filter((part) => part !== null).join(' · ')
            return (
              <li
                key={item.key}
                className="m-pdf-annot-comment"
                data-reply={depth > 0 ? 'true' : undefined}
                data-testid={`pdf-annot-comment-${item.key}`}
              >
                {meta && <span className="m-pdf-annot-meta">{meta}</span>}
                <span className="m-pdf-annot-body">{item.contents}</span>
                {editing && (
                  <div className="m-pdf-annot-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      data-testid={`pdf-annot-edit-${item.key}`}
                      onClick={() => {
                        if (item.saved?.locked) {
                          services.showToast(t('pdfAnnotLocked'))
                          return
                        }
                        setEditingItem(item.key)
                        setText(item.contents)
                      }}
                    >
                      {t('memoEdit')}
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      data-testid={`pdf-annot-delete-${item.key}`}
                      onClick={() => deleteItem(item)}
                    >
                      {t('memoDelete')}
                    </Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {!editing && ctx.canEdit && (
          <div className="m-pdf-annot-actions">
            <Button
              type="button"
              variant="secondary"
              icon={<IconAnnotEdit size={iconPx('m')} />}
              data-testid="pdf-annot-thread-edit"
              onClick={() => {
                // editing turns on a render later; the memo stays open and opens again then
                pendingEditThread.current = thread
                armPending('thread')
                ctx.enterEdit()
              }}
            >
              {t('pdfAnnotEditMemo')}
            </Button>
          </div>
        )}
        {editing && (
          <div className="m-pdf-annot-composer">
            {editingItem === null && authorField}
            <textarea
              className="mobile-input m-pdf-annot-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-label={
                editingItem === null ? t('pdfAnnotReplyPlaceholder') : t('memoPlaceholder')
              }
              placeholder={
                editingItem === null ? t('pdfAnnotReplyPlaceholder') : t('memoPlaceholder')
              }
              rows={2}
              data-testid="pdf-annot-thread-text"
            />
            <div className="m-pdf-annot-memo-foot">
              {editingItem === null && authorLine}
              {editingItem !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEditingItem(null)
                    setText('')
                  }}
                >
                  {t('cancel')}
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                disabled={!text.trim()}
                onClick={submitThread}
                data-testid="pdf-annot-thread-submit"
              >
                {editingItem === null ? t('memoReply') : t('save')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  )

  // ── the annotation list (spec 3.7) ──
  useEffect(() => {
    if (!flash) return
    const timer = setTimeout(() => setFlash(null), ANNOT_LIST_FLASH_MS)
    return () => clearTimeout(timer)
  }, [flash])
  const goToRow = (row: AnnotListRow) => {
    setListOpen(false)
    viewerRef.current?.scrollToPageRect(row.pageIndex, row.rect)
    setFlash((prev) => ({ pageIndex: row.pageIndex, rect: row.rect, n: (prev?.n ?? 0) + 1 }))
  }
  const listSheetNode = (
    <AnnotListSheet
      open={listOpen}
      model={model}
      edits={edits}
      editing={editing}
      t={t}
      onGo={goToRow}
      onDelete={(row) => dispatch(annotListDeleteOps(row))}
      onClose={() => setListOpen(false)}
    />
  )

  // pins stay out of the way of the other tools' surfaces
  const showPins = activeTool === null || activeTool === 'highlighter'
  const surface = barOn ? (memoArmed ? 'note' : 'paint') : 'off'

  return {
    blocksTextSelection: surface === 'note',
    textSelectionActions: [
      selectionAction('highlight', t('pdfAnnotHighlight'), 'highlight'),
      selectionAction('underline', t('pdfAnnotUnderline'), 'underline'),
      selectionAction('memo', t('pdfAnnotMemo'), 'memo'),
      selectionAction('strikeout', t('pdfAnnotStrikeout'), 'strikeout', true),
      selectionAction('squiggly', t('pdfAnnotSquiggly'), 'squiggly', true),
    ],
    viewTextSelectionActions: [
      viewSelectionAction('highlight', t('pdfAnnotHighlight'), 'highlight'),
      viewSelectionAction('underline', t('pdfAnnotUnderline'), 'underline'),
      viewSelectionAction('memo', t('pdfAnnotMemo'), 'memo'),
    ],
    toolPanel: panel,
    moreItems: [
      {
        id: 'pdfAnnotList',
        label: t('pdfAnnotList'),
        icon: <IconAnnotList size={iconPx('m')} />,
        onPress: () => setListOpen(true),
      },
    ],
    stageExtras: (
      <>
        {stripNode}
        {noteSheetNode}
        {threadSheetNode}
        {listSheetNode}
      </>
    ),
    renderPageOverlay: (page) => (
      <>
        <AnnotPageLayer
          page={page}
          edits={edits}
          saved={catalog.saved(page.pageIndex)}
          runs={catalog.runs(page.pageIndex)}
          surface={surface}
          router={ctx.ink.router}
          showPins={showPins}
          preview={previewOf(page.pageIndex)}
          ensureSaved={ensureSaved}
          ensureRuns={ensureRuns}
          onPaintMove={onPaintMove}
          onPaintEnd={onPaintEnd}
          onTap={onTap}
          listenTaps={activeTool === null}
          onQuietTap={onQuietTap}
          onNoteAt={onNoteAt}
          onOpenThread={onOpenThread}
          openNoteLabel={t('pdfAnnotOpenNote')}
        />
        {flash?.pageIndex === page.pageIndex && (
          <div
            key={flash.n}
            className="m-pdf-annot-flash"
            style={pdfRectToCss(page.geom, flash.rect, page.scale)}
            data-testid="pdf-annot-list-flash"
          />
        )}
      </>
    ),
  }
}
