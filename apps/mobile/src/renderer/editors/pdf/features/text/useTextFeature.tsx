// The Text box tool (spec 3.7, S9; PC "annotation text box" and "edit text"): a tap on empty
// page area opens a new annotation text box (a FreeText `freetext` drawing, freeTextModel.ts),
// a tap on document text opens its block (PC text-block.ts) for editing in place (PC
// textEdits). Text boxes, pending or saved in the file, reopen to change their text, style and
// width, move by a drag and delete as a whole. Pending page-text inserts (PC textInserts, which
// only the AI and older recovery copies still make) preview the PC way, reopen, move and delete.
// Nothing here writes outside `services.dispatch`, and nothing changes unless the
// document is in edit mode with this tool on.
import './text.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { viewToPdf } from '../../../../../../../pdf/src/renderer/annotations'
import {
  isBlockEditOf,
  patchPendingEdits,
  planAiTextEdit,
  visibleInk,
  type LocalTextEdit,
} from '../../../../../../../pdf/src/renderer/text-edit-preview'
import type { TextBlock } from '../../../../../../../pdf/src/renderer/text-block'
import { joinBlockLines, spliceBlockText } from '../../../../../../../pdf/src/renderer/text-wrap'
import type { TextEditInput } from '../../../../../../../pdf/src/shared/ipc'
import type { SavedFreeTextRead } from '../../../../../../../pdf/src/shared/saved-annots'
import { useBackLayer } from '../../../../shell/backStack'
import type {
  Op,
  PdfFeatureChrome,
  PdfFeatureContext,
  PdfFeaturePage,
  PdfOpenDraft,
} from '../../edit/types'
import { readSavedPages, takeRedrawNotice } from '../ink/layer/savedInk'
import type { PdfSelectedText } from '../../view/textSelectionModel'
import { createDraftHistory, draftDiffers } from './draftHistory'
import {
  freeTextBoxesOn,
  freeTextDraftAt,
  freeTextDraftOf,
  freeTextDraftUnchanged,
  freeTextEditOf,
  freeTextLocked,
  freeTextOn,
  freeTextTargetNow,
  freeTextWithWidth,
  isLockedTextBox,
  moveTextBoxOps,
  newFreeTextDrawing,
  plainFreeText,
  type FreeTextDraft,
  type TextBoxItem,
} from './freeTextModel'
import { createPageText, type PageText } from './pageText'
import { attachPressGuard, type PressGuard } from './pressGuard'
import { TextPageLayer } from './TextPageLayer'
import { TextStyleBar } from './TextStyleBar'
import {
  blockAt,
  charList,
  DEFAULT_TEXT_COLOR,
  DEFAULT_TEXT_FONT,
  DEFAULT_TEXT_SIZE,
  draftFromPendingEdit,
  draftFromPendingInsert,
  editDraftFor,
  editDraftIsOriginal,
  editDraftUnchanged,
  editInputOf,
  fontIdsIn,
  insertInputOf,
  insertStyleOf,
  lineDraftFor,
  pageHasText,
  predictEditFont,
  stepTextSize,
  textEditListOps,
  uncoverableChars,
  type EditDraft,
  type InsertDraft,
  type TextDraft,
  type TextFontId,
} from './textModel'

/** Finger tolerance around text blocks, CSS px. */
const BLOCK_SLOP_PX = 8

/** The message about a box the document cannot take: it goes when the box does. */
const REFUSED_TOAST = 'pdf-text-refused'

/** What putting a draft into the document takes. */
type DraftPlan =
  | { readonly kind: 'unchanged' }
  | {
      readonly kind: 'ops'
      readonly ops: Op[]
      /** Runs once the ops are in (a notice, the style the next box starts with). */
      readonly after?: () => void
    }
  /** The document cannot take it; `say` tells the person why. */
  | { readonly kind: 'refused'; readonly say: string }

/** `stale`: the person changed the draft while the engine was being asked. */
type CommitResult = 'done' | 'stale' | { readonly refused: string }

type InsertStyle = Pick<InsertDraft, 'fontSize' | 'color' | 'font' | 'bold'>
type SelectionRequest = PdfSelectedText & { readonly remove: boolean }

/** What the session asks of the open box, by the callbacks of the last render. */
interface DraftApi {
  settle(): Promise<string | null>
  step(dir: 'undo' | 'redo'): boolean
  planDraft(d: TextDraft, copy: boolean): Promise<DraftPlan>
  tellRefused(say: string): void
}

/** The saved text boxes of one open document, by original page index (spec S12, T9 reader). */
interface SavedBoxes {
  readonly model: unknown
  readonly byPage: ReadonlyMap<number, readonly SavedFreeTextRead[]>
}

const NO_SAVED: readonly SavedFreeTextRead[] = []

export function useTextFeature(ctx: PdfFeatureContext): PdfFeatureChrome {
  const { editing, toolActive, services, model, edits, t } = ctx
  const active = editing && toolActive
  const ctxRef = useRef(ctx)
  ctxRef.current = ctx
  const activeRef = useRef(active)
  activeRef.current = active

  const [draft, setDraftState] = useState<TextDraft | null>(null)
  const [selectionRequest, setSelectionRequest] = useState<SelectionRequest | null>(null)
  const draftRef = useRef<TextDraft | null>(null)
  const mountedRef = useRef(false)
  const draftApiRef = useRef<DraftApi | null>(null)
  /** The open box as the session knows it. */
  const openInputRef = useRef<PdfOpenDraft>({
    flush: async () => {
      const refused = await draftApiRef.current!.settle()
      if (refused) draftApiRef.current!.tellRefused(refused)
      return refused === null
    },
    peek: async () => {
      const d = draftRef.current
      const plan = d ? await draftApiRef.current!.planDraft(d, true) : null
      return plan?.kind === 'ops' ? plan.ops : []
    },
    undo: () => draftApiRef.current!.step('undo'),
    redo: () => draftApiRef.current!.step('redo'),
  })
  /** Bumped by every change the person makes to the open box (not by background probes):
      a commit that awaited the engine applies only if nothing was typed meanwhile. */
  const userRevRef = useRef(0)
  /** The steps of the open draft: undo and redo act on them while it is open. */
  const historyRef = useRef(createDraftHistory())
  /** Takes the open box off the session's list of open inputs. */
  const unregisterRef = useRef<(() => void) | null>(null)
  const setDraft = useCallback(
    (next: TextDraft | null) => {
      const prev = draftRef.current
      // another box, or the same tap answered by a line instead of its block
      if (
        !prev ||
        !next ||
        prev.kind !== next.kind ||
        (prev.kind === 'edit' && next.kind === 'edit' && prev.rect !== next.rect)
      )
        historyRef.current.clear()
      draftRef.current = next
      setDraftState(next)
      // the session hears of it at once, not at the next render: a save that has just put the
      // box in must not count it as still open
      if (next) unregisterRef.current ??= services.registerDraft(openInputRef.current)
      else if (prev) {
        unregisterRef.current?.()
        unregisterRef.current = null
        services.dismissToast(REFUSED_TOAST)
      }
      // what is in the recovery copy is out of date, a closed box included
      if (prev && (!next || draftDiffers(prev, next))) services.draftChanged()
    },
    [services],
  )
  const setUserDraft = useCallback(
    (next: TextDraft | null, drag?: object) => {
      userRevRef.current += 1
      const prev = draftRef.current
      if (prev && next) historyRef.current.record(prev, next, drag)
      setDraft(next)
    },
    [setDraft],
  )
  const [busy, setBusyState] = useState(false)
  const busyRef = useRef(false)
  const setBusy = (b: boolean) => {
    busyRef.current = b
    setBusyState(b)
  }
  /** The style new text boxes start with (the last one confirmed, this session). */
  const insertStyleRef = useRef<InsertStyle>({
    fontSize: DEFAULT_TEXT_SIZE,
    color: DEFAULT_TEXT_COLOR,
    font: DEFAULT_TEXT_FONT,
    bold: false,
  })
  /** Scanned pages already told about, per document. */
  const scannedToldRef = useRef(new Set<number>())

  // The file's own text boxes, read once per document when the tool first needs them: to pick
  // and change them, and to draw one a pending move took off the page bitmap
  const [savedBoxes, setSavedBoxes] = useState<SavedBoxes | null>(null)
  const movesSavedBox = (edits.annotMoves ?? []).some((m) => m.annot.type === 'freetext')
  const needSaved = (active || movesSavedBox) && savedBoxes?.model !== model
  useEffect(() => {
    if (!needSaved) return
    let stale = false
    const done = (byPage: Map<number, SavedFreeTextRead[]>) => {
      if (!stale) setSavedBoxes({ model, byPage })
    }
    // the same read the eraser and the lasso use
    void readSavedPages(model, (...args) => services.engine().readSavedAnnots(...args))
      .then((answer) => {
        const byPage = new Map<number, SavedFreeTextRead[]>()
        for (const page of answer)
          byPage.set(
            page.pageIndex,
            page.annots.filter((a): a is SavedFreeTextRead => a.type === 'freetext'),
          )
        done(byPage)
      })
      .catch(() => done(new Map()))
    return () => {
      stale = true
    }
  }, [model, needSaved, services])
  const savedByPage = savedBoxes?.model === model ? savedBoxes.byPage : null

  // Page text is per document: a save reloads the document and starts over
  const pageText = useMemo<PageText>(() => createPageText(model), [model])
  const pageTextRef = useRef(pageText)
  pageTextRef.current = pageText
  useEffect(() => {
    scannedToldRef.current = new Set()
    // the save took what was typed; a new box begun since then belongs to no old object and stays
    const d = draftRef.current
    if (d && !(d.kind === 'freetext' && !d.target && d.pageIndex < model.pages.length))
      setDraft(null)
  }, [model, setDraft])

  const toast = useCallback(
    (message: string, tone: 'info' | 'error' = 'info') => services.showToast({ message, tone }),
    [services],
  )

  /** Whether the page leaves with the next save, or is no longer in the document at all. */
  const pageGone = useCallback(
    (pageIndex: number): boolean => {
      const now = services.getEdits()
      const pages = services.getModel().pages.length + now.blankPages.length
      return now.deleted.has(pageIndex) || pageIndex >= pages
    },
    [services],
  )
  /** Closes the open box with nothing of it in the document; Redo opens it again as it was. */
  const closeKept = useCallback(() => {
    const d = draftRef.current
    if (!d) return
    const history = historyRef.current
    historyRef.current = createDraftHistory()
    setDraft(null)
    services.keepClosedDraft(() => {
      const c = ctxRef.current
      if (!mountedRef.current || !c.editing || pageGone(d.pageIndex)) return false
      setUserDraft(d)
      historyRef.current = history
      if (!activeRef.current) c.setActiveTool('textbox')
      return true
    })
  }, [pageGone, services, setDraft, setUserDraft])
  /** Why the document cannot take the open box, with the way to give up what was typed in it. */
  const tellRefused = useCallback(
    (say: string) => {
      const refused = draftRef.current
      services.showToast({
        message: say,
        tone: 'error',
        id: REFUSED_TOAST,
        // a box refused only because a save is being written can go in a moment later
        ...(refused && !services.isSaving()
          ? { action: { label: ctxRef.current.t('pdfTextDiscard'), onPress: closeKept } }
          : {}),
      })
    },
    [closeKept, services],
  )
  const canDraw = useCallback(
    (text: string, font?: string, bold?: boolean, italic?: boolean) =>
      services.engine().canDrawText(text, font, bold, italic),
    [services],
  )

  // ── opening drafts ────────────────────────────────────────────────────────

  /** Opens a box; not while a save is written, which could neither take nor keep it. */
  const openDraft = useCallback(
    (d: TextDraft): boolean => {
      if (services.isSaving()) {
        toast(ctxRef.current.t('saveStateSaving'))
        return false
      }
      if (pageGone(d.pageIndex)) {
        // what is typed there could not be kept
        toast(ctxRef.current.t('pdfPagesDeletedHint'))
        return false
      }
      setUserDraft(d)
      return true
    },
    [pageGone, services, setUserDraft, toast],
  )

  /** Dry-run the draft's run once (PC startBlockEdit probe) and read its fonts' names. */
  const probeEditDraft = useCallback(
    (d: EditDraft) => {
      const sameDraft = (cur: TextDraft | null): cur is EditDraft =>
        !!cur && cur.kind === 'edit' && cur.rect === d.rect && cur.pageIndex === d.pageIndex
      const pt = pageTextRef.current
      void runFontNamesOf(pt, d).then((runFontNames) => {
        const cur = draftRef.current
        if (sameDraft(cur)) setDraft({ ...cur, runFontNames })
      })
      if (d.editId) return
      const probe: TextEditInput = {
        pageIndex: d.pageIndex,
        rect: d.rect,
        oldText: d.oldText,
        newText: d.oldText,
        fontSize: d.fontSize,
      }
      void services
        .engine()
        .validateTextEdits(services.getModel().originalBytes, [probe])
        .then(([v]) => {
          const cur = draftRef.current
          if (!v || !sameDraft(cur)) return
          if (v.invisible) {
            // An OCR layer over a page picture: nothing visible to edit (scan edits are 2nd edition)
            setDraft(null)
            toast(t('pdfTextScannedPage'))
            return
          }
          if (v.reason) {
            // The block cannot be matched as one unit: the tapped line instead (PC fallback),
            // only while the draft is untouched
            if (
              cur.block &&
              cur.tapLine &&
              cur.value === (cur.foldBase ?? cur.oldText) &&
              !historyRef.current.canRedo()
            ) {
              void pageTextRef.current.entry(cur.pageIndex).then((entry) => {
                if (!sameDraft(draftRef.current) || !cur.tapLine) return
                const line = lineDraftFor(cur.pageIndex, cur.tapLine, entry)
                setDraft(line)
                probeEditDraftRef.current(line)
              })
            }
            return
          }
          const ink = v.baseColor ? visibleInk(v.baseColor, undefined) : undefined
          setDraft({
            ...cur,
            ...(v.bounds ? { cover: v.bounds } : {}),
            ...(ink && !cur.seedInk ? { seedInk: ink } : {}),
          })
        })
        .catch(() => {
          // the cover falls back to the run's rect; the commit validates again
        })
    },
    [services, setDraft, t, toast],
  )
  const probeEditDraftRef = useRef(probeEditDraft)
  probeEditDraftRef.current = probeEditDraft

  const openEditDraft = useCallback(
    (d: EditDraft): boolean => {
      if (!openDraft(d)) return false
      probeEditDraft(d)
      return true
    },
    [openDraft, probeEditDraft],
  )

  /** A new annotation text box whose top-left corner is the tap (spec S9). */
  const openBoxAt = useCallback(
    (pageIndex: number, vx: number, vy: number) => {
      const geom = ctxRef.current.pageGeom(pageIndex)
      openDraft(freeTextDraftAt(pageIndex, vx, vy, insertStyleRef.current, geom))
    },
    [openDraft],
  )

  /** Document text under a tap: a pending edit of the block, a fold of pending line
      edits inside it (PC foldBlockValue), or a fresh draft. */
  const openBlock = useCallback(
    (pageIndex: number, block: TextBlock, py: number, request?: SelectionRequest) => {
      const pt = pageTextRef.current
      void pt.entry(pageIndex).then((entry) => {
        if (!activeRef.current || draftRef.current || pt !== pageTextRef.current) return
        const open = (draft: EditDraft) => {
          if (!request) {
            openEditDraft(draft)
            return
          }
          const text = request.text
          const index = draft.value.indexOf(text)
          if (!text.trim() || index < 0 || index !== draft.value.lastIndexOf(text)) {
            if (request.remove) toast(ctxRef.current.t('pdfTextNoMatch'))
            openEditDraft(draft)
            return
          }
          const end = index + text.length
          if (!openEditDraft({ ...draft, initialSelection: [index, request.remove ? index : end] }))
            return
          // the removal is a step of its own, so undo brings the text back
          const opened = draftRef.current
          if (request.remove && opened)
            setUserDraft({
              ...opened,
              value: draft.value.slice(0, index) + draft.value.slice(end),
            })
        }
        const pending = services.getEdits().textEdits.filter((e) => e.input.pageIndex === pageIndex)
        const owner = pending.find((e) => isBlockEditOf(e, block))
        if (owner) {
          open(draftFromPendingEdit(owner, entry))
          return
        }
        const fresh = editDraftFor(pageIndex, block, entry, py)
        const inside = pending.filter((e) => {
          if (e.input.blockSource !== undefined || e.input.translate) return false
          const r = e.input.rect
          const cx = (r[0] + r[2]) / 2
          const cy = (r[1] + r[3]) / 2
          return (
            cx >= block.rect[0] && cx <= block.rect[2] && cy >= block.rect[1] && cy <= block.rect[3]
          )
        })
        if (inside.length === 0) {
          open(fresh)
          return
        }
        if (!fresh.block) {
          // One line with a pending edit: reopen it
          open(draftFromPendingEdit(inside[0]!, entry))
          return
        }
        const folded = spliceBlockText(
          joinBlockLines(block.lines.map((l) => l.text)),
          inside.map((e) => ({ oldText: e.input.oldText, newText: e.input.newText })),
        )
        if (folded === null) {
          open(draftFromPendingEdit(inside[0]!, entry))
          return
        }
        open({
          ...fresh,
          value: folded,
          foldBase: folded,
          foldedIds: inside.map((e) => e.id),
        })
      })
    },
    [openEditDraft, services, setUserDraft, toast],
  )

  useEffect(() => {
    if (!selectionRequest) return
    setSelectionRequest(null)
    if (!active) return
    const pt = pageText
    const {
      pageIndex,
      at: [x, y],
    } = selectionRequest
    void pt.blocks(pageIndex).then((blocks) => {
      if (!activeRef.current || draftRef.current || pt !== pageTextRef.current) return
      const block = blockAt(blocks, x, y, BLOCK_SLOP_PX / (ctxRef.current.viewer?.getScale() ?? 1))
      if (block) openBlock(pageIndex, block, y, selectionRequest)
      else toast(ctxRef.current.t('pdfTextNoMatch'))
    })
  }, [active, openBlock, pageText, selectionRequest, toast])

  const requestSelectionEdit = (selection: PdfSelectedText, remove: boolean) => {
    if (!ctxRef.current.editing || draftRef.current || busyRef.current) return
    setSelectionRequest({ ...selection, remove })
    ctxRef.current.setActiveTool('textbox')
  }

  // ── committing ────────────────────────────────────────────────────────────

  /** Applies ops; null when they are in, else what to tell the person. */
  const apply = useCallback(
    (ops: Op[]): string | null => {
      if (ops.length === 0 || services.dispatch(ops).failures.length === 0) return null
      // the op's own error is a note to developers
      return ctxRef.current.t(services.isSaving() ? 'saveStateSaving' : 'pdfTextFailed')
    },
    [services],
  )
  const dispatch = useCallback(
    (ops: Op[]): boolean => {
      const failed = apply(ops)
      if (failed) toast(failed, 'error')
      return failed === null
    },
    [apply, toast],
  )

  const refuseChars = useCallback(
    (chars: readonly string[]): DraftPlan => ({
      kind: 'refused',
      say: t('pdfTextCannotDraw', { chars: charList(chars) }),
    }),
    [t],
  )

  const planInsert = useCallback(
    async (d: InsertDraft): Promise<DraftPlan> => {
      // undone meanwhile, the text goes in as a new one
      const insertId = services.getEdits().textInserts.find((e) => e.id === d.insertId)?.id
      if (d.value.trim() === '')
        return insertId
          ? { kind: 'ops', ops: [{ op: 'removeTextInsert', id: insertId }] }
          : { kind: 'unchanged' }
      // Gate on a face the save can embed now, not at save time (PC confirmTextInsert)
      const { text } = insertStyleOf(d)
      const bad = await uncoverableChars(canDraw, text, d.font, d.bold).catch(() => [])
      if (bad.length > 0) return refuseChars(bad)
      return {
        kind: 'ops',
        ops: insertId
          ? [{ op: 'patchTextInsert', id: insertId, input: insertStyleOf(d) }]
          : [
              {
                op: 'addTextInsert',
                id: services.newId(),
                input: insertInputOf(d, ctxRef.current.pageGeom(d.pageIndex)),
              },
            ],
        after: () => {
          insertStyleRef.current = styleOf(d)
        },
      }
    },
    [canDraw, refuseChars, services],
  )

  const planEdit = useCallback(
    async (d: EditDraft): Promise<DraftPlan> => {
      const prev = services.getEdits().textEdits
      const existing = d.editId ? prev.find((e) => e.id === d.editId) : undefined
      if (editDraftUnchanged(d, existing)) return { kind: 'unchanged' }
      const owned = [...(existing ? [existing.id] : []), ...(d.foldedIds ?? [])]
      // Back to what the document says: the pending edits are moot
      if (editDraftIsOriginal(d))
        return { kind: 'ops', ops: owned.map((id): Op => ({ op: 'removeTextEdit', id })) }
      const input = editInputOf(d, pageTextRef.current.blocksNow(d.pageIndex))
      if (input === 'overflow') return { kind: 'refused', say: t('pdfTextOverflow') }
      const outcome =
        input.newText === ''
          ? ({ kind: 'ok' } as const)
          : await predictEditFont(
              canDraw,
              input.newText,
              d.knownChars,
              d.font,
              !!d.bold,
              d.runFontNames ?? (await runFontNamesOf(pageTextRef.current, d)),
            ).catch(() => ({ kind: 'ok' }) as const)
      if (outcome.kind === 'blocked') return refuseChars(outcome.chars)
      const bytes = services.getModel().originalBytes
      const planned = await planAiTextEdit(
        () => services.getEdits().textEdits.filter((e) => !owned.includes(e.id)),
        input,
        async (e) => (await services.engine().validateTextEdits(bytes, [e]))[0],
      )
      if ('reason' in planned) return { kind: 'refused', say: t('pdfTextNoMatch') }
      const id = d.editId ?? planned.owner?.id ?? services.newId()
      const baseInk =
        d.seedInk ?? (planned.baseColor ? visibleInk(planned.baseColor, undefined) : undefined)
      const te: LocalTextEdit = {
        id,
        input: planned.input,
        ...((planned.cover ?? d.cover) ? { cover: planned.cover ?? d.cover } : {}),
        ...(planned.moveBy ? { moveBy: planned.moveBy } : {}),
        ...(baseInk ? { baseInk } : {}),
      }
      const gone = new Set([...planned.gone, ...owned])
      gone.delete(id)
      const now = services.getEdits().textEdits
      return {
        kind: 'ops',
        ops: textEditListOps(now, patchPendingEdits(now, te, gone)),
        ...(outcome.kind === 'substitute'
          ? {
              after: () => toast(t('pdfTextFontSubstituted', { chars: charList(outcome.chars) })),
            }
          : {}),
      }
    },
    [canDraw, refuseChars, services, t, toast],
  )

  const savedByPageRef = useRef(savedByPage)
  savedByPageRef.current = savedByPage
  /** The draft over its box as the document has it now (freeTextTargetNow). */
  const retargeted = useCallback(
    (d: FreeTextDraft): FreeTextDraft => {
      if (!d.target) return d
      const now = services.getEdits()
      const saved = savedByPageRef.current?.get(d.pageIndex) ?? NO_SAVED
      const target = freeTextTargetNow(d, freeTextBoxesOn(d.pageIndex, now, saved), now)
      if (target) return { ...d, target }
      const { target: _gone, ...rest } = d
      return rest
    },
    [services],
  )

  /** `copy`: for a recovery copy, where one letter no font has must not cost the whole text. */
  const planFreeText = useCallback(
    async (draft: FreeTextDraft, copy: boolean): Promise<DraftPlan> => {
      const geom = ctxRef.current.pageGeom(draft.pageIndex)
      if (freeTextDraftUnchanged(draft, geom)) return { kind: 'unchanged' }
      let d = draft
      // Glyphs no app font has are refused before the box goes in, not at save time (spec S9)
      const text = plainFreeText(d.value)
      const bad: readonly string[] = await uncoverableChars(canDraw, text, d.font, d.bold).catch(
        () => [],
      )
      if (bad.length > 0) {
        if (!copy) return refuseChars(bad)
        d = { ...d, value: [...text].map((ch) => (bad.includes(ch) ? '?' : ch)).join('') }
      }
      d = retargeted(d)
      if (!d.target) {
        const drawing = newFreeTextDrawing(d, geom)
        if (!drawing) return { kind: 'unchanged' }
        return {
          kind: 'ops',
          ops: [{ op: 'addDrawing', id: services.newId(), drawing }],
          after: () => {
            insertStyleRef.current = styleOf(d)
          },
        }
      }
      const edit = freeTextEditOf(d, geom)
      if (edit.refused)
        return {
          kind: 'refused',
          say: t(edit.refused === 'locked' ? 'pdfAnnotLocked' : 'pdfInkTextReplied'),
        }
      return {
        kind: 'ops',
        ops: edit.ops,
        after: () => {
          // counted with the eraser's and the lasso's notice: once per document in all
          if (edit.redrawsOthers && takeRedrawNotice(services)) toast(t('pdfInkTextRedrawOthers'))
        },
      }
    },
    [canDraw, refuseChars, retargeted, services, t, toast],
  )

  const planDraft = useCallback(
    async (d: TextDraft, copy = false): Promise<DraftPlan> => {
      // a box goes with its page, as the ones already in the document do
      if (pageGone(d.pageIndex)) return { kind: 'unchanged' }
      if (d.kind === 'freetext') return planFreeText(d, copy)
      return d.kind === 'insert' ? planInsert(d) : planEdit(d)
    },
    [pageGone, planEdit, planFreeText, planInsert],
  )

  const runningRef = useRef<Promise<CommitResult> | null>(null)
  /** Puts the open draft into the document. Asked again while it is at work, it answers with the same outcome. */
  const commit = useCallback((): Promise<CommitResult> => {
    if (runningRef.current) return runningRef.current
    const d = draftRef.current
    if (!d) return Promise.resolve('done')
    const rev = userRevRef.current
    const work = async (): Promise<CommitResult> => {
      const plan = await planDraft(d)
      if (!draftRef.current) return 'done'
      if (userRevRef.current !== rev) return 'stale'
      if (plan.kind === 'refused') return { refused: plan.say }
      if (plan.kind === 'ops') {
        const failed = apply(plan.ops)
        if (failed) return { refused: failed }
        plan.after?.()
      } else if (historyRef.current.canRedo()) {
        // typed and undone: what Redo would bring back is in no other place
        closeKept()
        return 'done'
      }
      setDraft(null)
      return 'done'
    }
    setBusy(true)
    const run = work()
      .catch((): CommitResult => ({ refused: ctxRef.current.t('pdfTextFailed') }))
      .finally(() => {
        runningRef.current = null
        setBusy(false)
      })
    runningRef.current = run
    return run
  }, [apply, closeKept, planDraft, setDraft])

  /** Commits what is typed by the time it ends; null when it is in, else why it was refused. */
  const settle = useCallback(async (): Promise<string | null> => {
    for (;;) {
      const result = await commit()
      if (result === 'done') return null
      if (result !== 'stale') return result.refused
    }
  }, [commit])

  /** The check mark, Back and a tap elsewhere: a refused box stays open and says why. */
  const confirm = useCallback(() => {
    void commit().then((result) => {
      if (typeof result === 'object') tellRefused(result.refused)
    })
  }, [commit, tellRefused])
  useBackLayer(active && draft !== null, confirm)

  const composingRef = useRef<HTMLTextAreaElement | null>(null)
  const onComposing = useCallback((input: HTMLTextAreaElement | null) => {
    composingRef.current = input
  }, [])

  /** Undo and redo act on the open box: its typing, and its closing once it is as it opened. */
  const step = useCallback(
    (dir: 'undo' | 'redo'): boolean => {
      // a letter being composed (Hangul nearly always is) is put in first: the keyboard would
      // write it over the restored text
      const composing = composingRef.current
      if (composing) {
        composing.blur()
        composing.focus({ preventScroll: true })
      }
      const d = draftRef.current
      if (!d) return false
      const next = historyRef.current[dir](d)
      if (next) {
        userRevRef.current += 1
        setDraft(next)
      } else if (dir === 'undo') {
        // one Undo too many: Redo brings the box back, and then what was typed in it
        if (historyRef.current.canRedo()) closeKept()
        else setDraft(null)
      }
      return true
    },
    [closeKept, setDraft],
  )

  // An open box is part of the document: it counts as unsaved, a save or share commits it first,
  // and a recovery copy holds what it would add
  draftApiRef.current = { settle, step, planDraft, tellRefused }
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      unregisterRef.current?.()
      unregisterRef.current = null
    }
  }, [])
  /** Why the box came back; said once the tool is on again, after the tool's own hint. */
  const cameBackRef = useRef<string | null>(null)
  // Leaving the tool or edit mode commits the open box. A refused one is never dropped: the tool
  // comes back on with the box open, so the text can be put right
  useEffect(() => {
    if (active) {
      if (cameBackRef.current) tellRefused(cameBackRef.current)
      cameBackRef.current = null
      return
    }
    if (!draftRef.current) return
    void settle().then((refused) => {
      if (!refused || !draftRef.current || !mountedRef.current) return
      if (activeRef.current) {
        tellRefused(refused)
        return
      }
      cameBackRef.current = refused
      if (!ctxRef.current.editing) ctxRef.current.enterEdit()
      ctxRef.current.setActiveTool('textbox')
    })
  }, [active, settle, tellRefused])

  // ── taps ──────────────────────────────────────────────────────────────────

  const onTap = useCallback(
    (pageIndex: number, vx: number, vy: number) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        // A tap elsewhere confirms the open box (PC: the editor commits on blur)
        confirm()
        return
      }
      const c = ctxRef.current
      const geom = c.pageGeom(pageIndex)
      const [px, py] = viewToPdf(geom, vx, vy)
      const pt = pageTextRef.current
      void pt.entry(pageIndex).then(async (entry) => {
        if (!activeRef.current || draftRef.current) return
        if (!pageHasText(entry)) {
          if (!scannedToldRef.current.has(pageIndex)) {
            scannedToldRef.current.add(pageIndex)
            toast(t('pdfTextScannedPage'))
          }
          openBoxAt(pageIndex, vx, vy)
          return
        }
        const blocks = await pt.blocks(pageIndex)
        if (!activeRef.current || draftRef.current) return
        const scale = c.viewer?.getScale() ?? 1
        const block = blockAt(blocks, px, py, BLOCK_SLOP_PX / Math.max(scale, 0.01))
        if (block) openBlock(pageIndex, block, py)
        else openBoxAt(pageIndex, vx, vy)
      })
    },
    [confirm, openBlock, openBoxAt, t, toast],
  )

  const onOpenBox = useCallback(
    (item: TextBoxItem) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        confirm()
        return
      }
      const c = ctxRef.current
      // locked in the file: it is read where it stands
      if (isLockedTextBox(item)) {
        toast(c.t('pdfAnnotLocked'))
        return
      }
      const now = services.getEdits()
      if (!openDraft(freeTextDraftOf(item, c.pageGeom(item.pageIndex), now))) return
      // said as it opens, so nothing typed is lost to the refusal (spec S12)
      if (item.source.kind === 'saved' && item.source.annot.hasReplies)
        toast(c.t('pdfInkTextReplied'))
    },
    [confirm, openDraft, services, toast],
  )

  const onMoveBox = useCallback(
    (item: TextBoxItem, dx: number, dy: number) => {
      if (!activeRef.current) return
      if (isLockedTextBox(item)) toast(ctxRef.current.t('pdfAnnotLocked'))
      else dispatch(moveTextBoxOps(item, dx, dy, ctxRef.current.pageGeom(item.pageIndex)))
    },
    [dispatch, toast],
  )

  const onOpenInsert = useCallback(
    (id: string) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        confirm()
        return
      }
      const insert = services.getEdits().textInserts.find((e) => e.id === id)
      if (insert) openDraft(draftFromPendingInsert(insert))
    },
    [confirm, openDraft, services],
  )

  const onMoveInsert = useCallback(
    (id: string, origin: [number, number]) => {
      if (!activeRef.current) return
      dispatch([{ op: 'patchTextInsert', id, input: { origin } }])
    },
    [dispatch],
  )

  const onOpenEdit = useCallback(
    (id: string) => {
      if (!activeRef.current || busyRef.current) return
      if (draftRef.current) {
        confirm()
        return
      }
      const te = services.getEdits().textEdits.find((e) => e.id === id)
      if (!te) return
      void pageTextRef.current
        .entry(te.input.pageIndex)
        .then((entry) => openEditDraft(draftFromPendingEdit(te, entry)))
    },
    [confirm, openEditDraft, services],
  )

  const patchDraft = useCallback(
    (patch: (d: TextDraft) => TextDraft, drag?: object) => {
      const d = draftRef.current
      if (!d) return
      // nothing typed into a box that cannot take it is lost at the check mark (spec S12)
      if (d.kind === 'freetext' && freeTextLocked(d)) toast(ctxRef.current.t('pdfInkTextReplied'))
      else {
        const on = ctxRef.current.pageGeom(d.pageIndex)
        setUserDraft(patch(d.kind === 'freetext' ? freeTextOn(d, on) : d), drag)
      }
    },
    [setUserDraft, toast],
  )

  const onDraftWidth = useCallback(
    (widthPt: number, drag?: object) =>
      patchDraft(
        (d) =>
          d.kind === 'freetext'
            ? freeTextWithWidth(d, widthPt, ctxRef.current.pageGeom(d.pageIndex))
            : d,
        drag,
      ),
    [patchDraft],
  )

  const onDelete = useCallback(() => {
    const d = draftRef.current
    if (!d || busyRef.current) return
    if (d.kind === 'freetext') {
      // a box in the document goes as a whole (a saved one with a pending move drops it first)
      if (d.target) {
        const now = retargeted({ ...d, value: '' })
        const geom = ctxRef.current.pageGeom(d.pageIndex)
        // already gone from the document: only the input is left to close
        if (now.target && !dispatch(freeTextEditOf(now, geom).ops)) return
      }
      setDraft(null)
      return
    }
    if (d.kind === 'insert') {
      if (d.insertId && !dispatch([{ op: 'removeTextInsert', id: d.insertId }])) return
      setDraft(null)
      return
    }
    // Delete the whole run, as if the box was emptied and confirmed (PC deleteDraftRun)
    setUserDraft({ ...d, value: '' })
    confirm()
  }, [confirm, dispatch, retargeted, setDraft, setUserDraft])

  // one tap is one finger or the pen: the layers ask whether a press is part of something else
  const pressGuardRef = useRef<PressGuard | null>(null)
  useEffect(() => {
    if (!active || typeof document === 'undefined') return
    const guard = attachPressGuard(document)
    pressGuardRef.current = guard
    return () => {
      guard.detach()
      pressGuardRef.current = null
    }
  }, [active])
  const strayPress = useCallback(
    (pointerId: number) => pressGuardRef.current?.stray(pointerId) ?? false,
    [],
  )

  // ── chrome ────────────────────────────────────────────────────────────────

  const renderPageOverlay = useCallback(
    (page: PdfFeaturePage) => (
      <TextPageLayer
        page={page}
        inserts={edits.textInserts}
        edits={edits.textEdits}
        boxes={freeTextBoxesOn(page.pageIndex, edits, savedByPage?.get(page.pageIndex) ?? NO_SAVED)}
        draft={draft && draft.pageIndex === page.pageIndex ? draft : null}
        active={active}
        inputLabel={t(draft?.kind === 'edit' ? 'pdfTextEditLabel' : 'pdfTextInputLabel')}
        boxLabel={t('pdfInkToolTextBox')}
        resizeLabel={t('pdfInkTextResize')}
        strayPress={strayPress}
        readOnly={draft?.kind === 'freetext' && freeTextLocked(draft)}
        onTap={onTap}
        onOpenBox={onOpenBox}
        onMoveBox={onMoveBox}
        onDraftWidth={onDraftWidth}
        onOpenInsert={onOpenInsert}
        onMoveInsert={onMoveInsert}
        onOpenEdit={onOpenEdit}
        onComposing={onComposing}
        onDraftValue={(value) => patchDraft((d) => ({ ...d, value }))}
      />
    ),
    [
      active,
      draft,
      edits,
      onDraftWidth,
      onMoveBox,
      onOpenBox,
      savedByPage,
      onComposing,
      onMoveInsert,
      onOpenEdit,
      onOpenInsert,
      onTap,
      patchDraft,
      strayPress,
      t,
    ],
  )

  const bar =
    draft && active ? (
      <TextStyleBar
        t={t}
        busy={busy}
        state={
          draft.kind !== 'edit'
            ? {
                bold: draft.bold,
                size: draft.fontSize,
                color: draft.color,
                font: draft.font,
                documentStyle: false,
              }
            : {
                bold: !!draft.bold,
                size: draft.size ?? draft.fontSize,
                color: draft.color,
                font: draft.font,
                documentStyle: true,
                documentFontNames: draft.runFontNames,
                ...(draft.seedInk ? { documentInk: draft.seedInk } : {}),
              }
        }
        onBold={() =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, bold: !d.bold }
              : withOptional(d, 'bold', d.bold ? undefined : (true as const)),
          )
        }
        onSize={(dir) =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, fontSize: stepTextSize(d.fontSize, dir) }
              : withOptional(d, 'size', stepTextSize(d.size ?? d.fontSize, dir)),
          )
        }
        onColor={(color) =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, color: color ?? DEFAULT_TEXT_COLOR }
              : withOptional(d, 'color', color),
          )
        }
        onFont={(font: TextFontId | undefined) =>
          patchDraft((d) =>
            d.kind !== 'edit'
              ? { ...d, font: font ?? DEFAULT_TEXT_FONT }
              : withOptional(d, 'font', font),
          )
        }
        onDelete={onDelete}
        onConfirm={confirm}
      />
    ) : null

  return {
    blocksTextSelection: draft !== null,
    // behind the long-press menu's [More] (spec 3.4)
    textSelectionActions: [
      {
        id: 'edit',
        label: t('pdfTextSelectionEdit'),
        more: true,
        run: (selection) => requestSelectionEdit(selection, false),
      },
      {
        id: 'delete',
        label: t('pdfTextSelectionDelete'),
        more: true,
        run: (selection) => requestSelectionEdit(selection, true),
      },
    ],
    // what the tool does is said by the handwriting bar's text box module (ink/tools/textBoxLink)
    renderPageOverlay,
    textDraft: draft ?? undefined,
    // while typing, the style bar takes the edit bar's place instead of stacking on it
    // (apps/mobile/DESIGN.md, one bottom bar at a time)
    ...(bar ? { stageExtras: bar, hideDefaultEditToolbar: true } : {}),
  }
}

/** The style a next new box starts with. */
const styleOf = (d: InsertDraft | FreeTextDraft): InsertStyle => ({
  fontSize: d.fontSize,
  color: d.color,
  font: d.font,
  bold: d.bold,
})

/** BaseFont names of the fonts the draft's run is drawn with. */
async function runFontNamesOf(pt: PageText, d: EditDraft): Promise<string[]> {
  const [entry, names] = await Promise.all([pt.entry(d.pageIndex), pt.fontNames(d.pageIndex)])
  return fontIdsIn(entry, d.rect).flatMap((id) => {
    const n = names.get(id)
    return n ? [n] : []
  })
}

/** Set or clear an optional draft field (undefined removes it, so "unchanged" checks hold). */
function withOptional<K extends 'bold' | 'size' | 'color' | 'font'>(
  d: EditDraft,
  key: K,
  value: EditDraft[K] | undefined,
): EditDraft {
  const next = { ...d } as Record<string, unknown>
  if (value === undefined) delete next[key]
  else next[key] = value
  return next as unknown as EditDraft
}
