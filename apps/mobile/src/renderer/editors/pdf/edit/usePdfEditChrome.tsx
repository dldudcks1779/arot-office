// The edit frame on top of the PDF viewer (spec 3.3, S3, design system 5.6): the handwriting bar
// (features/ink/InkBar.tsx: pen slots, pen menu, hand and text highlighters, eraser, lasso, text
// box, sign, [⋯]) in the approved layout of docs/plans/mobile-pdf-ink.md, undo/redo in the app
// bar, the frame's More-sheet entries, the Save As sheet, and the feature slots joined in. The
// bar replaces the shell's edit toolbar; AI is not on it (the approved layout).
import { iconPx } from '../../../ds'
import './pdfEdit.css'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { IconProps } from '../../../components/icons/svgIcon'
import type { MobileStringKey } from '../../../i18n/strings'
import type { EditorQuickActionItem } from '../../../shell/EditorShell'
import { pdfPageGeom, type PdfWorkspaceChrome, type PdfWorkspaceContext } from '../view'
import type { PdfSelectionOptions } from '../view/PdfTextSelection'
import { grownPageGeom, pendingGrowth } from '../view/pageGrowth'
import { hiddenAnnotIdsByPage } from '../../../../../../pdf/src/renderer/hidden-annots'
import { MOBILE_WINDOW_MEDIUM_PX, useViewportLayout } from '../../../shell/useViewportLayout'
import { INK_BAR_NAMES_MIN_PX, InkBar, isInkToolId, useInkState } from '../features/ink'
import { savedInkStoreFor } from '../features/ink/layer'
import type { PdfEditSession } from './editSession'
import {
  PDF_FEATURE_ORDER,
  PDF_FEATURES,
  usePdfFeatureChromes,
  type PdfFeatureSet,
} from './features'
import { IconPdfLink, IconPdfPages, IconPdfRedact } from './icons'
import { createPageMarks } from './pageMarks'
import { PdfSaveAsSheet } from './PdfSaveAsSheet'
import { PdfSignedSaveSheet } from './PdfSignedSaveSheet'
import { useInkFingerTaps } from './useInkFingerTaps'
import { usePenDirectWrite } from './usePenDirectWrite'
import {
  PDF_MORE_FEATURES,
  PDF_TOOL_FEATURES,
  PDF_TOOLS_WITHOUT_TEXT_SELECTION,
  type PdfAnnotationChoice,
  type PdfFeatureContext,
  type PdfFeatureId,
  type PdfMoreFeatureId,
  type PdfSignedWriteChoice,
  type PdfToolId,
} from './types'

interface FrameEntry {
  readonly label: MobileStringKey
  readonly Icon: (props: IconProps) => ReactNode
}

const MORE_ENTRIES: Readonly<Record<PdfMoreFeatureId, FrameEntry>> = {
  pages: { label: 'pdfEditPages', Icon: IconPdfPages },
  link: { label: 'pdfEditLink', Icon: IconPdfLink },
  redact: { label: 'pdfRedactTitle', Icon: IconPdfRedact },
}

type ChoiceResolver = (choice: PdfAnnotationChoice | null) => void
type SignedWriteResolver = (choice: PdfSignedWriteChoice | null) => void

/**
 * The `useExtension` hook of the viewer Workspace (view/startPdfDocument.tsx) for one
 * edit session. Same function for every document model of that session.
 */
export function createPdfEditExtension(
  session: PdfEditSession,
  features: PdfFeatureSet = PDF_FEATURES,
): (ctx: PdfWorkspaceContext) => PdfWorkspaceChrome {
  return function usePdfEditExtension(ctx: PdfWorkspaceContext): PdfWorkspaceChrome {
    const { model, mode, canEdit, lang, t, viewer } = ctx
    const edits = useSyncExternalStore(session.store.subscribe, session.store.getSnapshot)
    const editing = mode === 'edit' && canEdit
    const { isTablet, width } = useViewportLayout()
    // the handwriting row sits under the app bar from the medium window up: a tablet held
    // upright (about 820px wide) gets the same row as the approved portrait mockup
    const inkTopRow = width >= MOBILE_WINDOW_MEDIUM_PX
    const inkHandle = useInkState()
    const [activeTool, setActiveTool] = useState<PdfToolId | null>(null)
    useEffect(() => {
      if (!editing) setActiveTool(null)
    }, [editing])
    // a reloaded document (after a save) starts with the tools off; the Workspace stays
    // mounted through the reload, so this is the hook's own reset
    const [toolModel, setToolModel] = useState(model)
    if (toolModel !== model) {
      setToolModel(model)
      setActiveTool(null)
    }
    // [Shapes] is a way of the pen: another tool, the tools off or edit mode left puts it away,
    // so the pen writes strokes when it comes back (a pen from view mode included)
    const { shape: inkShape, setShape: setInkShape } = inkHandle.state
    useEffect(() => {
      if (activeTool !== 'pen' && inkShape !== null) setInkShape(null)
    }, [activeTool, inkShape, setInkShape])

    // Save As asks here while the Workspace is mounted
    const [askOpen, setAskOpen] = useState(false)
    const resolverRef = useRef<ChoiceResolver | null>(null)
    const answer = useCallback((choice: PdfAnnotationChoice | null) => {
      const resolve = resolverRef.current
      resolverRef.current = null
      setAskOpen(false)
      resolve?.(choice)
    }, [])
    useEffect(() => {
      session.setAnnotationPrompt(
        () =>
          new Promise<PdfAnnotationChoice | null>((resolve) => {
            resolverRef.current?.(null)
            resolverRef.current = resolve
            setAskOpen(true)
          }),
      )
      return () => {
        session.setAnnotationPrompt(null)
        resolverRef.current?.(null)
        resolverRef.current = null
      }
    }, [])

    // writing over a certificate-signed file asks here while the Workspace is mounted
    const [signedAsk, setSignedAsk] = useState<{ open: boolean; canCopy: boolean }>({
      open: false,
      canCopy: true,
    })
    const signedResolverRef = useRef<SignedWriteResolver | null>(null)
    const answerSigned = useCallback((choice: PdfSignedWriteChoice | null) => {
      const resolve = signedResolverRef.current
      signedResolverRef.current = null
      setSignedAsk((prev) => ({ ...prev, open: false }))
      resolve?.(choice)
    }, [])
    useEffect(() => {
      session.setSignedWritePrompt(
        ({ canCopy }) =>
          new Promise<PdfSignedWriteChoice | null>((resolve) => {
            signedResolverRef.current?.(null)
            signedResolverRef.current = resolve
            setSignedAsk({ open: true, canCopy })
          }),
      )
      return () => {
        session.setSignedWritePrompt(null)
        signedResolverRef.current?.(null)
        signedResolverRef.current = null
      }
    }, [])

    // unsaved margins grow the page box (spec S11; features/ink/pageTools)
    const pageGrowth = useMemo(() => pendingGrowth(edits.margins), [edits.margins])
    const pageGeom = useCallback(
      (pageIndex: number) =>
        grownPageGeom(
          pdfPageGeom(model, pageIndex, edits.rotations.get(pageIndex) ?? 0),
          pageGrowth?.get(pageIndex),
        ),
      [model, edits.rotations, pageGrowth],
    )
    const contextFor = (feature: PdfFeatureId): PdfFeatureContext => ({
      feature,
      model,
      mode,
      canEdit,
      editing,
      lang,
      t,
      viewer,
      edits,
      activeTool,
      toolActive: activeTool !== null && PDF_TOOL_FEATURES[activeTool] === feature,
      setActiveTool,
      enterEdit: ctx.enterEdit,
      pageGeom,
      services: session.services,
      ink: inkHandle.state,
    })
    const chromes = usePdfFeatureChromes(features, contextFor)
    // a pen on a page in view mode switches to edit mode and writes (spec S4)
    const penDirect = usePenDirectWrite({ ...ctx, session, ink: inkHandle.state, setActiveTool })
    // two fingers undo, three redo, while editing with the pen menu's switch on (decision 0259)
    useInkFingerTaps({
      on: editing && inkHandle.state.fingerTapUndo,
      services: session.services,
      router: inkHandle.state.router,
    })

    // the bar turns one tool on (or all off) and tells the feature that answers it
    const selectTool = (tool: PdfToolId | null) => {
      if (tool === activeTool) return
      const previous = activeTool
      setActiveTool(tool)
      if (tool !== null) {
        if (isInkToolId(tool)) inkHandle.actions.rememberTool(tool)
        chromes[PDF_TOOL_FEATURES[tool]].onToolPress?.(true, tool)
      } else if (previous !== null) {
        chromes[PDF_TOOL_FEATURES[previous]].onToolPress?.(false, previous)
      }
    }
    const toolPanel =
      activeTool === null
        ? null
        : (PDF_FEATURE_ORDER.map((id) => chromes[id].toolPanel).find((p) => p !== undefined) ??
          null)
    const toolHint =
      activeTool === null
        ? null
        : (PDF_FEATURE_ORDER.map((id) => chromes[id].toolHint).find((h) => h !== undefined) ?? null)

    // the tools live in the handwriting bar; only undo and redo go to the app bar
    const quickActions: EditorQuickActionItem[] = editing
      ? [
          { id: 'undo', label: t('undo'), onPress: () => void session.services.undo() },
          { id: 'redo', label: t('redo'), onPress: () => void session.services.redo() },
        ]
      : []

    const moreItems: EditorQuickActionItem[] = [
      ...(canEdit
        ? PDF_MORE_FEATURES.filter(
            (id) => editing || (id === 'pages' && model.pages.length > 0),
          ).map((id): EditorQuickActionItem => {
            const { label, Icon } = MORE_ENTRIES[id]
            return {
              id: `pdfEdit-${id}`,
              label: t(label),
              icon: <Icon size={iconPx('m')} />,
              onPress: () => {
                if (id === 'pages' && session.hasPendingRedactions()) {
                  session.services.showToast({
                    message: t('pdfRedactStructureBlocked'),
                    tone: 'error',
                  })
                  return
                }
                chromes[id].onMorePress?.()
              },
            }
          })
        : []),
      ...PDF_FEATURE_ORDER.flatMap((id) => chromes[id].moreItems ?? []),
    ]

    const overlayIds = PDF_FEATURE_ORDER.filter((id) => chromes[id].renderPageOverlay)
    const annotationMode = PDF_FEATURE_ORDER.map((id) => chromes[id].annotationMode).find(
      (value) => value !== undefined,
    )
    const rotationDeltas = useMemo(
      () => (edits.rotations.size > 0 ? edits.rotations : undefined),
      [edits.rotations],
    )
    // saved annotations a pending delete, rewrite or move holds leave the page bitmaps
    // (spec S12 "who draws"); the edit layers draw what replaces them
    const hiddenAnnotIds = useMemo(() => {
      const byPage = hiddenAnnotIdsByPage({
        annotDeletes: edits.annotDeletes,
        annotMoves: edits.annotMoves,
      })
      return byPage.size > 0 ? byPage : undefined
    }, [edits.annotDeletes, edits.annotMoves])

    // the unsaved work for the page previews; the file's annotations are read for a moved one
    const savedInk = savedInkStoreFor(model, session.services.engine)
    const savedRead = useSyncExternalStore(savedInk.subscribe, savedInk.version)
    const { formWidgets } = chromes.form
    const { redactionMarks } = chromes.redact
    const { textDraft } = chromes.text
    const pageMarks = useMemo(
      () =>
        createPageMarks({
          edits,
          saved: savedInk.get,
          widgets: formWidgets,
          redactions: redactionMarks,
          draft: textDraft,
        }),
      // `savedRead` names the saved pages read so far
      [edits, savedInk, savedRead, formWidgets, redactionMarks, textDraft],
    )

    const hideDefaultEditToolbar = PDF_FEATURE_ORDER.some(
      (id) => chromes[id].hideDefaultEditToolbar,
    )
    // one bottom bar on a phone: a feature's own bar (the text style bar, redaction) takes the
    // handwriting bar's place there; a tablet keeps its row under the app bar, so the pages stay
    const showInkBar = editing && (inkTopRow || !hideDefaultEditToolbar)
    const replacingFeature = PDF_FEATURE_ORDER.find((id) => chromes[id].replaceTextSelectionActions)
    const onNoTextAtHold = PDF_FEATURE_ORDER.map((id) => chromes[id].onNoTextAtHold).find(
      (fn) => fn !== undefined,
    )
    // the long-press menu (spec 3.4): a feature replacing it gets the old flat menu; else
    // editing shows one line with the rest behind [More], viewing an editable document
    // offers the actions that switch to edit, and a locked document only copies
    const selectionMenu = ((): Pick<PdfSelectionOptions, 'actions' | 'moreActions'> => {
      if (editing) {
        if (replacingFeature) {
          return { actions: chromes[replacingFeature].textSelectionActions ?? [] }
        }
        const all = PDF_FEATURE_ORDER.flatMap((id) => chromes[id].textSelectionActions ?? [])
        return {
          actions: all.filter((action) => !action.more),
          moreActions: all.filter((action) => action.more),
        }
      }
      if (!canEdit) return {}
      const viewActions = PDF_FEATURE_ORDER.flatMap(
        (id) => chromes[id].viewTextSelectionActions ?? [],
      )
      return viewActions.length > 0 ? { actions: viewActions, moreActions: [] } : {}
    })()

    return {
      quickActions,
      // the shell's own edit toolbar never shows: the handwriting bar is the edit bar (the
      // tablet's is empty and hides itself, which keeps the page chip)
      showDefaultEditToolbar: hideDefaultEditToolbar || (editing && !isTablet) ? false : undefined,
      moreItems,
      stageExtras: (
        <>
          {showInkBar && (
            <InkBar
              t={t}
              layout={inkTopRow ? 'top' : 'bottom'}
              showNames={inkTopRow && width >= INK_BAR_NAMES_MIN_PX}
              width={width}
              activeTool={activeTool}
              ink={inkHandle.state}
              actions={inkHandle.actions}
              toolPanel={toolPanel}
              toolHint={toolHint}
              moreItems={moreItems}
              onTool={selectTool}
            />
          )}
          {penDirect.hint}
          {PDF_FEATURE_ORDER.map((id) =>
            chromes[id].stageExtras ? (
              <Fragment key={id}>{chromes[id].stageExtras}</Fragment>
            ) : null,
          )}
          <PdfSaveAsSheet
            open={askOpen}
            t={t}
            onChoose={(choice) => answer(choice)}
            onCancel={() => answer(null)}
          />
          <PdfSignedSaveSheet
            open={signedAsk.open}
            canCopy={signedAsk.canCopy}
            t={t}
            onChoose={(choice) => answerSigned(choice)}
            onCancel={() => answerSigned(null)}
          />
        </>
      ),
      renderPageOverlay:
        overlayIds.length > 0
          ? (page) => (
              <>
                {overlayIds.map((id) => (
                  <Fragment key={id}>{chromes[id].renderPageOverlay!(page)}</Fragment>
                ))}
              </>
            )
          : undefined,
      keepPage: textDraft?.pageIndex,
      rotationDeltas,
      pageGrowth,
      annotationMode,
      hiddenAnnotIds,
      penDirect: penDirect.writer,
      penDown: inkHandle.state.router.penDown,
      pageMarks,
      pageNotes: chromes.pages.pageNotes,
      hideFastScrollbar: editing && (activeTool !== null || hideDefaultEditToolbar),
      textSelection: {
        modeKey: `${mode}:${activeTool ?? ''}:${hideDefaultEditToolbar ? 'custom' : ''}:${replacingFeature ?? ''}`,
        enabled:
          (activeTool === null || !PDF_TOOLS_WITHOUT_TEXT_SELECTION.has(activeTool)) &&
          !PDF_FEATURE_ORDER.some((id) => chromes[id].blocksTextSelection),
        ...selectionMenu,
        onNoTextAtHold,
      },
    }
  }
}
