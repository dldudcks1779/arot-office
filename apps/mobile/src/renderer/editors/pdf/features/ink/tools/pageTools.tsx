// Ink tool module "pageTools" (T17): page margins and note pages (spec S11), reached from
// [⋯] → Organize pages (the approved layout). Two halves:
// - the module (hosted by the draw feature) marks margins on the pages while editing: a dashed
//   line where the page ended before it was grown (a page whose margin removal is pending is
//   already shown at its old size, view/pageGrowth.ts);
// - `usePageToolSheets` (hosted by the pages feature) adds the organizer's two actions and
//   their sheets: Add margin (side, scope, width; Remove margin with its question) and Insert
//   a note page after (blank, lined or squared paper). The viewer shows a new note page in its
//   place at once, with its paper, and scrolls to it; it is written on like any other page.
// Both change the page structure, so pending redaction marks block them (pdfRedactStructureBlocked).
import '../pageTools/pageTools.css'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { iconPx } from '../../../../../ds'
import { pdfRectToCss } from '../../../../../../../../pdf/src/renderer/annotations'
import type { NotePaper } from '../../../../../../../../pdf/src/shared/ipc'
import type { PdfRect, SavedPageAnnots } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { MobileStringKey } from '../../../../../i18n/strings'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import { pdfPageGeom } from '../../../view/model'
import { blankPageOp, visiblePages } from '../../pages/pageOps'
import { IconMarginAdd, IconNotePage } from '../pageTools/icons'
import { takeRedrawNotice } from '../layer/savedInk'
import { knownSavedMargins, loadMarginFacts, loadSavedMargins } from '../pageTools/marginFacts'
import {
  countedKinds,
  loadNotePaper,
  marginBaseGeom,
  marginRemovalKind,
  marginTargetPages,
  originalVisibleBox,
  pageBoxOf,
  planMarginGrow,
  planMarginRemoval,
  saveNotePaper,
  type MarginItemKind,
  type MarginRemovalPlan,
  type MarginScope,
  type MarginSide,
  type MarginStep,
} from '../pageTools/marginPlan'
import {
  MarginRemoveDialog,
  MarginSheet,
  NotePageSheet,
  type MarginQuestion,
} from '../pageTools/PageToolSheets'
import type { InkToolChrome, InkToolModule } from '../types'

/** A margin change ready to run, with what it deletes. */
type MarginPlan = Pick<MarginRemovalPlan, 'ops' | 'counts' | 'redrawsOthers'>

const COUNT_KEYS: Readonly<Record<MarginItemKind, MobileStringKey>> = {
  pen: 'pdfInkPagesCountPen',
  highlighter: 'pdfInkPagesCountHighlighter',
  note: 'pdfInkPagesCountNote',
  textBox: 'pdfInkPagesCountTextBox',
  shape: 'pdfInkPagesCountShape',
  signature: 'pdfInkPagesCountSignature',
  link: 'pdfInkPagesCountLink',
  other: 'pdfInkPagesCountOther',
  formField: 'pdfInkPagesCountFormField',
  locked: 'pdfInkPagesCountLocked',
}

/** "Pen writing 4, note 1" in the screen language. */
export function marginItemList(
  t: PdfFeatureContext['t'],
  counts: ReadonlyMap<MarginItemKind, number>,
): string {
  return countedKinds(counts)
    .map(({ kind, n }) => t(COUNT_KEYS[kind], { n }))
    .join(t('pdfInkPagesListJoin'))
}

// ── the page marks (module) ────────────────────────────────────────────────

/** Rounding of page sizes to CSS pixels does not count as a margin. */
const MARGIN_EDGE_SLACK_PX = 1

function usePageTools(ctx: PdfFeatureContext): InkToolChrome {
  const { model, edits, editing } = ctx
  const margins = edits.margins
  const [saved, setSaved] = useState(() => knownSavedMargins(model))
  // a pending margin change needs the file's record to draw the original page edge
  const wantsRead = editing && (margins?.size ?? 0) > 0
  useEffect(() => {
    setSaved(knownSavedMargins(model))
    if (!wantsRead) return
    let live = true
    loadSavedMargins(ctx.services, model).then(
      (read) => live && setSaved(read),
      () => {},
    )
    return () => {
      live = false
    }
  }, [model, wantsRead, ctx.services])

  if (!editing || ((margins?.size ?? 0) === 0 && !hasSavedMargin(saved))) return {}

  const renderPageOverlay = (page: PdfFeaturePage): ReactNode => {
    const pending = margins?.get(page.pageIndex)
    const record = saved?.get(page.pageIndex)
    const original = record?.originalBox && !record.marginBoxChanged ? record.originalBox : null
    let box: PdfRect
    if (original && !(pending && 'remove' in pending) && !pending?.removeSaved) {
      // a page grown before as well: its first edge is the one to show
      box = originalVisibleBox(original)
    } else if (pending && !('remove' in pending)) {
      box = pageBoxOf(marginBaseGeom(pdfPageGeom(model, page.pageIndex), pending))
    } else {
      return null
    }
    const edge = pdfRectToCss(page.geom, box, page.scale)
    // a page turned since has its margin on another side of the screen
    const sides = [
      edge.left > MARGIN_EDGE_SLACK_PX && 'left',
      edge.top > MARGIN_EDGE_SLACK_PX && 'top',
      edge.left + edge.width < page.width - MARGIN_EDGE_SLACK_PX && 'right',
      edge.top + edge.height < page.height - MARGIN_EDGE_SLACK_PX && 'bottom',
    ].filter(Boolean)
    return (
      <div
        className="m-pdf-ink-margin-edge"
        style={edge}
        data-sides={sides.join(' ')}
        aria-hidden="true"
        data-testid={`pdf-ink-margin-edge-${page.pageIndex}`}
      />
    )
  }
  return { renderPageOverlay }
}

function hasSavedMargin(saved: ReadonlyMap<number, SavedPageAnnots> | undefined): boolean {
  if (!saved) return false
  for (const p of saved.values()) if (p.originalBox && !p.marginBoxChanged) return true
  return false
}

export const pageToolsModule: InkToolModule = {
  id: 'pageTools',
  tool: null,
  useTool: usePageTools,
}

// ── the organizer's actions and sheets ─────────────────────────────────────

/** One extra action of the page organizer. */
export interface PageToolAction {
  readonly id: string
  readonly label: string
  readonly icon: ReactNode
  readonly onPress: () => void
  readonly testId: string
}

export interface PageToolSheetsInput {
  /** The page "current page" means: the organizer's last picked page, else the shown one. */
  readonly anchorPage: () => number | null
  /** Closes the organizer before a sheet opens (one sheet at a time). */
  readonly closeOrganizer: () => void
}

export function usePageToolSheets(
  ctx: PdfFeatureContext,
  input: PageToolSheetsInput,
): { actions: readonly PageToolAction[]; sheets: ReactNode } {
  const { model, edits, editing, t, services } = ctx
  const [marginOpen, setMarginOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [anchor, setAnchor] = useState<number | null>(null)
  const [side, setSide] = useState<MarginSide>('right')
  const [scope, setScope] = useState<MarginScope>('current')
  const [step, setStep] = useState<MarginStep>(0.5)
  const [paper, setPaper] = useState<NotePaper>(() => loadNotePaper())
  const [saved, setSaved] = useState(() => knownSavedMargins(model))
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<{ question: MarginQuestion; plan: MarginPlan } | null>(null)
  const editingRef = useRef(editing)
  editingRef.current = editing
  // the note page just inserted: scrolled to once the viewer shows it
  const [scrollTo, setScrollTo] = useState<number | null>(null)
  useEffect(() => {
    if (scrollTo === null) return
    setScrollTo(null)
    ctx.viewer?.scrollToPage(scrollTo)
  }, [scrollTo, ctx.viewer])

  useEffect(() => {
    if (editing) return
    setMarginOpen(false)
    setNoteOpen(false)
    setAsk(null)
  }, [editing])
  // another document model (after a save): its own read, and no plan made from the old one
  const modelRef = useRef(model)
  modelRef.current = model
  useEffect(() => {
    setSaved(knownSavedMargins(model))
    setAsk(null)
    if (!marginOpen) return
    let live = true
    loadSavedMargins(services, model).then(
      (read) => live && setSaved(read),
      () => {},
    )
    return () => {
      live = false
    }
  }, [model, marginOpen, services])

  const documentPages = model.pages.length
  const visible = useMemo(() => visiblePages(edits, documentPages), [edits, documentPages])
  const targets = marginTargetPages(scope, anchor, visible, documentPages)
  const removable = targets.filter((p) => marginRemovalKind(p, edits, saved?.get(p)) !== null)

  const blockedByRedactions = (): boolean => {
    if (!services.hasPendingRedactions()) return false
    services.showToast({ message: t('pdfRedactStructureBlocked'), tone: 'error' })
    return true
  }

  const openMargin = () => {
    if (!editingRef.current || blockedByRedactions()) return
    setAnchor(input.anchorPage())
    input.closeOrganizer()
    setMarginOpen(true)
  }

  const openNote = () => {
    if (!editingRef.current || blockedByRedactions()) return
    const page = input.anchorPage()
    if (page === null) return
    setAnchor(page)
    input.closeOrganizer()
    setNoteOpen(true)
  }

  const grow = () => {
    if (!editingRef.current || blockedByRedactions() || targets.length === 0) return
    const current = services.getEdits()
    const plan = planMarginGrow(
      targets,
      side,
      step,
      current,
      (p) => pdfPageGeom(model, p, current.rotations.get(p) ?? 0),
      (p) => saved?.get(p),
    )
    askOrApply('replace', plan)
  }

  /** Runs the batch at once, or asks first when it deletes something the person made. */
  const askOrApply = (question: MarginQuestion, plan: MarginPlan) => {
    // nothing in the margin: no question (mockup 12)
    if (plan.counts.size === 0) applyMargin(plan)
    else setAsk({ question, plan })
  }

  const applyMargin = (plan: MarginPlan) => {
    if (!dispatchOrSay([...plan.ops])) return
    setMarginOpen(false)
    if (plan.redrawsOthers && takeRedrawNotice(services))
      services.showToast(t('pdfInkRedrawOthers'))
  }

  const remove = async () => {
    if (!editingRef.current || busy || blockedByRedactions() || removable.length === 0) return
    setBusy(true)
    let facts: Awaited<ReturnType<typeof loadMarginFacts>>
    try {
      facts = await loadMarginFacts(services, model, removable)
    } catch {
      services.showToast({ message: t('pdfInkPagesReadFailed'), tone: 'error' })
      return
    } finally {
      setBusy(false)
    }
    if (!editingRef.current || modelRef.current !== model) return
    const current = services.getEdits()
    const plan = planMarginRemoval(
      removable,
      current,
      (p) => facts.get(p) ?? null,
      (p) => pdfPageGeom(model, p, current.rotations.get(p) ?? 0),
    )
    if (plan.blocked.size > 0) {
      services.showToast({
        message: t('pdfInkPagesRemoveBlocked', { list: marginItemList(t, plan.blocked) }),
        tone: 'error',
      })
      return
    }
    if (plan.ops.length > 0) askOrApply('remove', plan)
  }

  const dispatchOrSay = (ops: Parameters<typeof services.dispatch>[0]): boolean => {
    if (!editingRef.current || blockedByRedactions()) return false
    const result = services.dispatch(ops)
    if (result.failures.length > 0) {
      services.showToast({ message: t('pdfPagesActionFailed'), tone: 'error' })
      return false
    }
    return true
  }

  const insertNote = () => {
    if (!editingRef.current || anchor === null || blockedByRedactions()) return
    const { op, pageIndex } = blankPageOp(edits, documentPages, ctx.pageGeom, anchor, 'after')
    if (!dispatchOrSay([{ ...op, paper }])) return
    saveNotePaper(paper)
    setNoteOpen(false)
    setScrollTo(pageIndex)
  }

  const actions: PageToolAction[] = [
    {
      id: 'margin',
      label: t('pdfInkPagesMarginAdd'),
      icon: <IconMarginAdd size={iconPx('m')} />,
      onPress: openMargin,
      testId: 'pdf-pages-margin',
    },
    {
      id: 'note',
      label: t('pdfInkPagesNoteAdd'),
      icon: <IconNotePage size={iconPx('m')} />,
      onPress: openNote,
      testId: 'pdf-pages-note',
    },
  ]

  const sheets = (
    <>
      <MarginSheet
        open={marginOpen && editing}
        t={t}
        side={side}
        scope={scope}
        step={step}
        canGrow={targets.length > 0}
        canRemove={removable.length > 0}
        busy={busy}
        onSide={setSide}
        onScope={setScope}
        onStep={setStep}
        onGrow={grow}
        onRemove={() => void remove()}
        onClose={() => setMarginOpen(false)}
      />
      <NotePageSheet
        open={noteOpen && editing && anchor !== null}
        t={t}
        paper={paper}
        afterNumber={anchor === null ? 0 : visible.indexOf(anchor) + 1}
        onPaper={setPaper}
        onInsert={insertNote}
        onClose={() => setNoteOpen(false)}
      />
      <MarginRemoveDialog
        question={ask?.question ?? 'remove'}
        list={editing && ask ? marginItemList(t, ask.plan.counts) : null}
        t={t}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          const plan = ask?.plan
          setAsk(null)
          if (plan) applyMargin(plan)
        }}
      />
    </>
  )
  return { actions, sheets }
}
