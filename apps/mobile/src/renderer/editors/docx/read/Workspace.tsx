import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from 'react'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import { Sheet } from '../../../components/Sheet'
import { Button, DocSkeleton, FloatingSurface, iconPx, useFloatingReporter } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { MobileStringKey } from '../../../i18n/strings'
import { EditorShell, type EditorQuickActionItem } from '../../../shell/EditorShell'
import type { EditorWorkspaceProps } from '../../editorKind'
import { clearFindHighlights, findInRenderedText, paintFindHighlights } from '../../markdownFind'
import type {
  DocxEditability,
  DocxEditBlock,
  DocxEditorHandle,
  DocxPickedImage,
  DocxToolbarProps,
  MountDocxEditor,
} from '../contract'
import { renderDocxFlow } from './flow'
import type { DocxReadResult } from './parseOffThread'
import { HomePageGridIcon } from '../../../components/icons/home'
import type { DocxPageHandle } from '../page/PageView'
import { docxViewLayout, rememberDocxViewLayout } from '../page/layout'
import { useDocxHistory } from '../ui/useDocxHistory'
import './flow.css'

const PageView = lazy(() => import('../page/PageView'))

function FindHighlight({ matches, current }: { matches: Range[]; current: number }) {
  const floating = useFloatingReporter()
  useEffect(() => {
    const match = matches[current]
    if (!match) return
    paintFindHighlights(window, matches, current)
    floating.programScroll()
    match.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    return () => clearFindHighlights(window)
  }, [matches, current, floating])
  return null
}

interface Props extends EditorWorkspaceProps {
  /** When the document started opening (Date.now()). */
  openedAt: number
  docKey: string
  savedPageBytes: Uint8Array | null
  unsavedPageBytes: () => Promise<Uint8Array | null>
  result: Promise<DocxReadResult | null>
  original: Uint8Array | null
  editorContainer?: HTMLElement | undefined
  getEditor: (options: Parameters<MountDocxEditor>[0]) => Promise<DocxEditorHandle | null>
  Toolbar: ComponentType<DocxToolbarProps> | null
  pickImage(): Promise<DocxPickedImage | null>
  editability: Promise<DocxEditability | null>
  initialLocation?: DocumentJumpTarget
}

const BLOCK_REASONS: Record<DocxEditBlock, MobileStringKey> = {
  encrypted: 'docxReadEncrypted',
  protected: 'docxReadProtected',
  trackedChanges: 'docxReadTracked',
  tooLarge: 'docxReadTooLarge',
  unsupported: 'docxReadUnsupported',
}

export default function Workspace({
  frame,
  mode,
  lang,
  theme,
  result,
  original,
  editorContainer,
  getEditor,
  Toolbar,
  pickImage,
  editability,
  docKey,
  openedAt,
  savedPageBytes,
  unsavedPageBytes,
  initialLocation,
}: Props) {
  const { t } = useMobileLocale()
  const [loaded, setLoaded] = useState<DocxReadResult | null>(null)
  const [decision, setDecision] = useState<DocxEditability | null>(null)
  const [editor, setEditor] = useState<DocxEditorHandle | null>(null)
  const [editorFailed, setEditorFailed] = useState(false)
  const [flowReady, setFlowReady] = useState(false)
  const [zoom, setZoom] = useState(1.2)
  const [find, setFind] = useState(false)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Range[]>([])
  const [current, setCurrent] = useState(0)
  const [fitted, setFitted] = useState(true)
  // what the placeholder waits for: the opening, later the other view
  const [waitingSince, setWaitingSince] = useState(openedAt)
  const [layout, setLayout] = useState(() =>
    initialLocation?.kind === 'docx' ? 'flow' : docxViewLayout(window.localStorage, docKey),
  )
  const initialJumpDoneRef = useRef(false)
  const [jumpHighlight, setJumpHighlight] = useState<{ matches: Range[]; current: number } | null>(
    null,
  )
  const layoutKey = useRef(docKey)
  const pageView = useRef<DocxPageHandle>(null)
  const editorElement = useRef<HTMLElement | undefined>(editorContainer)
  const flow = useRef<HTMLDivElement>(null)
  const editorHost = useRef<HTMLDivElement>(null)
  const parsed = loaded && 'parsed' in loaded ? loaded.parsed : null
  const canEdit = frame.canEdit && decision?.editable === true && !editorFailed
  const editing = canEdit && mode === 'edit'
  // undo and redo sit in the app bar like every editor's (apps/mobile/DESIGN.md)
  const history = useDocxHistory(editing && Toolbar ? editor : null, {
    undo: t('undo'),
    redo: t('redo'),
  })
  const readOnlyReason =
    loaded && 'error' in loaded
      ? loaded.error
      : editorFailed
        ? 'docxReadUnsupported'
        : decision?.editable === false
          ? BLOCK_REASONS[decision.reason ?? 'unsupported']
          : undefined
  const showingPages = layout === 'page' && (mode === 'view' || readOnlyReason !== undefined)
  const closeFind = useCallback(() => setFind(false), [])
  const switchLayout = () => {
    const next = layout === 'page' ? 'flow' : 'page'
    setFind(false)
    setWaitingSince(Date.now())
    setLayout(next)
    rememberDocxViewLayout(window.localStorage, docKey, next)
  }

  const pageThumbs = (only: 'wide' | 'narrow'): EditorQuickActionItem => ({
    id: 'pageThumbs',
    label: t('homePageThumbnails'),
    icon: <HomePageGridIcon size={iconPx('m')} />,
    only,
    onPress: () => pageView.current?.showThumbnails(),
  })
  const toPages: EditorQuickActionItem = {
    id: 'pageView',
    label: t('pageView'),
    shortLabel: t('pageViewShort'),
    showLabel: true,
    onPress: switchLayout,
  }

  useEffect(() => {
    if (layoutKey.current === docKey) return
    layoutKey.current = docKey
    rememberDocxViewLayout(window.localStorage, docKey, layout)
  }, [docKey, layout])

  useEffect(() => {
    let live = true
    void result.then((data) => {
      if (live) setLoaded(data)
    })
    return () => {
      live = false
    }
  }, [result])

  useEffect(() => {
    let live = true
    void editability.then((data) => {
      if (live) setDecision(data)
    })
    return () => {
      live = false
    }
  }, [editability])

  useEffect(() => {
    if (!flow.current || !parsed || editor || showingPages) return
    setFlowReady(false)
    return renderDocxFlow(flow.current, parsed, () => setFlowReady(true))
  }, [parsed, editor, showingPages])

  useEffect(() => {
    if (
      !parsed ||
      !original ||
      editor ||
      !Toolbar ||
      !canEdit ||
      (!editing && !editorElement.current)
    )
      return
    let live = true
    const container = editorElement.current ?? document.createElement('div')
    editorElement.current = container
    setEditorFailed(false)
    void getEditor({
      container,
      parsed,
      originalBytes: original,
      editable: false,
      theme:
        theme === 'system'
          ? document.documentElement.dataset.theme === 'dark'
            ? 'dark'
            : 'light'
          : theme,
      lang,
    }).then(
      (handle) => {
        if (live) setEditor(handle)
      },
      () => {
        if (live) setEditorFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [parsed, original, editor, Toolbar, editing, canEdit, getEditor, theme, lang])

  useEffect(() => {
    const element = editorElement.current
    const host = editorHost.current
    if (!editor || !element || !host) return
    host.append(element)
    return () => element.remove()
  }, [editor])

  useEffect(() => {
    editor?.setEditable(editing)
  }, [editor, editing])

  useEffect(() => {
    const ranges =
      find && flowReady && flow.current && !editor
        ? findInRenderedText(flow.current, query.trim())
        : []
    setMatches(ranges)
    setCurrent(0)
    if (find) setJumpHighlight(null)
  }, [query, find, flowReady, editor])

  useEffect(() => {
    if (
      initialJumpDoneRef.current ||
      !flowReady ||
      !flow.current ||
      editor ||
      showingPages ||
      initialLocation?.kind !== 'docx'
    ) {
      return
    }
    initialJumpDoneRef.current = true
    const needle = initialLocation.query.trim()
    if (!needle) return
    const ranges = findInRenderedText(flow.current, needle)
    if (ranges.length === 0) return
    const idx = Math.min(Math.max(0, initialLocation.occurrence ?? 0), ranges.length - 1)
    setJumpHighlight({ matches: ranges, current: idx })
  }, [flowReady, editor, showingPages, initialLocation])

  return (
    <EditorShell
      {...frame}
      showDefaultEditToolbar={false}
      mode={editing ? 'edit' : 'view'}
      canEdit={canEdit}
      noticeBanner={readOnlyReason ? t(readOnlyReason) : frame.noticeBanner}
      onDismissNotice={readOnlyReason ? undefined : frame.onDismissNotice}
      onSaveAs={canEdit ? frame.onSaveAs : undefined}
      quickActions={history}
      viewTools={
        !parsed
          ? []
          : showingPages
            ? [
                pageThumbs('wide'),
                {
                  id: 'fitWidth',
                  label: t('fitToWidth'),
                  showLabel: true,
                  visible: !fitted,
                  onPress: () => pageView.current?.fitToWidth(),
                },
                {
                  id: 'flowView',
                  label: t('flowView'),
                  shortLabel: t('flowViewShort'),
                  showLabel: true,
                  onPress: switchLayout,
                },
              ]
            : editor
              ? [toPages]
              : [
                  {
                    id: 'fontSmaller',
                    label: t('fontSmaller'),
                    onPress: () => setZoom((v) => Math.max(0.8, v - 0.15)),
                  },
                  {
                    id: 'fontBigger',
                    label: t('fontBigger'),
                    onPress: () => setZoom((v) => Math.min(2.4, v + 0.15)),
                  },
                  toPages,
                ]
      }
      moreItems={
        showingPages && parsed
          ? [pageThumbs('narrow')]
          : flowReady && !editor && !showingPages
            ? [{ id: 'docx-find', label: t('webFindQuery'), onPress: () => setFind(true) }]
            : []
      }
      onFitToWidth={() => (showingPages ? pageView.current?.fitToWidth() : setZoom(1.2))}
    >
      <div
        className="m-docx-workspace"
        data-testid="docx-workspace"
        style={{ '--docx-text-size': `${zoom}rem` } as CSSProperties}
      >
        {!loaded && <DocSkeleton active since={waitingSince} label={t('checkRunning')} />}
        {showingPages && parsed && (
          <Suspense
            fallback={<DocSkeleton active since={waitingSince} label={t('checkRunning')} />}
          >
            <PageView
              ref={pageView}
              parsed={parsed}
              savedBytes={savedPageBytes}
              unsavedBytes={unsavedPageBytes}
              lang={lang}
              since={waitingSince}
              onFitChange={setFitted}
            />
          </Suspense>
        )}
        {editor ? (
          <div className="m-docx-editor" ref={editorHost} hidden={showingPages} />
        ) : (
          <div
            className="m-docx-view"
            data-testid="docx-read-view"
            ref={flow}
            hidden={showingPages}
          />
        )}
        <FloatingSurface
          key={editor ? 'editor' : 'flow'}
          target={editor ? editorHost : flow}
          active={!showingPages}
        />
        {Toolbar && editor && editing && <Toolbar handle={editor} pickImage={pickImage} />}
      </div>
      {!find && !editor && jumpHighlight && (
        <FindHighlight matches={jumpHighlight.matches} current={jumpHighlight.current} />
      )}
      <Sheet
        open={find && !editor}
        title={t('webFindQuery')}
        closeLabel={t('webFindClose')}
        onClose={closeFind}
        modal={false}
        initialDetent="auto"
        testId="docx-find-sheet"
      >
        <FindHighlight matches={matches} current={current} />
        <div className="m-docx-find">
          <input
            type="search"
            className="mobile-input"
            aria-label={t('webFindQuery')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <output>
            {matches.length
              ? `${current + 1} / ${matches.length}`
              : query
                ? t('webFindNoMatch')
                : ''}
          </output>
          <Button
            disabled={!matches.length}
            onClick={() => setCurrent((value) => (value + matches.length - 1) % matches.length)}
          >
            {t('webFindPrev')}
          </Button>
          <Button
            disabled={!matches.length}
            onClick={() => setCurrent((value) => (value + 1) % matches.length)}
          >
            {t('webFindNext')}
          </Button>
        </div>
      </Sheet>
    </EditorShell>
  )
}
