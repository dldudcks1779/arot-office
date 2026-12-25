import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import { themeLook } from '@genoffice/xmind-engine'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import {
  IconEdit,
  IconFileText,
  IconFitWidth,
  IconImage,
  IconMemo,
  IconPlus,
  IconTextFormat,
} from '../../components/MobileIcons'
import { Sheet } from '../../components/Sheet'
import {
  IconMindmapBoundary,
  IconMindmapChild,
  IconMindmapFoldAll,
  IconMindmapLabel,
  IconMindmapLink,
  IconMindmapPresent,
  IconMindmapSibling,
  IconMindmapSummary,
  IconMindmapTheme,
  IconMindmapTrash,
  IconMindmapUnfoldAll,
} from '../../components/icons/mindmap'
import {
  ActionTiles,
  Button,
  EditBar,
  InlineNotice,
  StickyActions,
  iconPx,
  type ActionTile,
  type EditBarItem,
} from '../../ds'
import { useKeepScreenOn } from '../../home/keepScreenOn'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { EditorShell, type EditorQuickActionItem } from '../../shell/EditorShell'
import { useViewportLayout } from '../../shell/useViewportLayout'
import type { EditorWorkspaceProps } from '../editorKind'
import type { MindmapDocumentController } from './document'
import { FormatSheet } from './FormatSheet'
import { MindmapCanvas } from './MindmapCanvas'
import { MindmapPresentChrome } from './MindmapPresent'
import { QuickAddBar } from './QuickAddBar'
import { ShareExportSheet } from './ShareExportSheet'
import { MindmapSheetSwitcher } from './SheetSwitcher'
import { ThemeLayoutSheet } from './ThemeLayoutSheet'
import { attachPictureToTopic, TopicFieldSheets } from './TopicFieldSheets'
import './mindmap.css'

export interface MindmapWorkspaceProps {
  readonly doc: MindmapDocumentController
  readonly workspaceProps: EditorWorkspaceProps
  readonly initialLocation?: DocumentJumpTarget
}

type SidePanelKind = 'none' | 'format' | 'theme'

/**
 * Mobile v2 track V1 mind map workspace: view/edit shell, quick-add pill, EditBar, non-modal
 * Format & Theme/Layout sheets (docked 360px side panel on >=840px), insert tiles, and topic
 * field sheets.
 */
export function MindmapWorkspace({ doc, workspaceProps, initialLocation }: MindmapWorkspaceProps) {
  const { frame, mode, canEdit } = workspaceProps
  const { t } = useMobileLocale()
  const { isTablet } = useViewportLayout()
  const state = useSyncExternalStore(doc.subscribe, doc.getState, doc.getState)
  const canvasColRef = useRef<HTMLDivElement | null>(null)
  const [noticeDismissed, setNoticeDismissed] = useState(false)
  const [panel, setPanel] = useState<SidePanelKind>('none')
  const [insertOpen, setInsertOpen] = useState(false)
  const [presentOpen, setPresentOpen] = useState(false)
  const [presentChromeVisible, setPresentChromeVisible] = useState(true)
  const presentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isEdit = mode === 'edit' && canEdit
  const canvasEditable = isEdit && !presentOpen
  const dockedPanel =
    isTablet ||
    (typeof window !== 'undefined' && window.innerHeight > 0 && window.innerHeight < 480)
  const tabs = doc.session.tabs()
  const activeKey = tabs.some((tab) => tab.key === state.activeSheetKey)
    ? state.activeSheetKey
    : (tabs[0]?.key ?? '')
  const activeSheetIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.key === activeKey),
  )
  const activeController = doc.getController(activeKey)
  const selectedIds = activeController?.selectedTopicIds() ?? []
  const selectedTopicId = selectedIds[0] ?? null
  const selectedTopic =
    selectedTopicId && activeController ? activeController.topic(selectedTopicId) : null
  const selection = activeController?.selection() ?? { kind: 'none' as const }
  const painterActive = Boolean(canvasEditable && activeController?.formatPainter.active)
  const presentGround = activeController ? themeLook(activeController.themeId).ground : undefined

  useKeepScreenOn(doc.host.client, presentOpen)

  const schedulePresentChromeHide = useCallback(() => {
    if (presentTimerRef.current) clearTimeout(presentTimerRef.current)
    presentTimerRef.current = setTimeout(() => {
      setPresentChromeVisible(false)
    }, 3000)
  }, [])

  const enterPresent = useCallback(() => {
    activeController?.commitEdit()
    setInsertOpen(false)
    setPanel('none')
    setPresentOpen(true)
    setPresentChromeVisible(true)
    schedulePresentChromeHide()
    requestAnimationFrame(() => {
      doc.getActiveController()?.zoomFit()
    })
  }, [activeController, doc, schedulePresentChromeHide])

  const exitPresent = useCallback(() => {
    if (presentTimerRef.current) {
      clearTimeout(presentTimerRef.current)
      presentTimerRef.current = null
    }
    setPresentOpen(false)
    requestAnimationFrame(() => {
      doc.getActiveController()?.zoomFit()
    })
  }, [doc])

  useEffect(() => {
    return () => {
      if (presentTimerRef.current) clearTimeout(presentTimerRef.current)
    }
  }, [])

  const stepPresentSheet = useCallback(
    (delta: -1 | 1) => {
      const next = tabs[activeSheetIndex + delta]
      if (!next) return
      doc.setActiveSheet(next.key)
      setPresentChromeVisible(true)
      schedulePresentChromeHide()
      requestAnimationFrame(() => {
        doc.getController(next.key)?.zoomFit()
      })
    },
    [tabs, activeSheetIndex, doc, schedulePresentChromeHide],
  )

  // Close edit-only panels when leaving edit mode.
  useEffect(() => {
    if (!isEdit) {
      setInsertOpen(false)
      setPanel('none')
    }
  }, [isEdit])

  // Back stack: cancel format painter, then close docked tablet panel.
  useBackLayer(painterActive, () => activeController?.endFormatPainter())
  useBackLayer(dockedPanel && isEdit && panel !== 'none', () => setPanel('none'))

  // Surface opening notices (preserved hidden elements or unknown theme) and re-translate on lang change.
  const openNoticeText = useMemo(() => {
    if (noticeDismissed) return null
    if (doc.notices.preserved > 0) {
      return t('mindmapNoticePreserved', { count: doc.notices.preserved })
    }
    if (doc.notices.unknownTheme) {
      return t('mindmapNoticeTheme')
    }
    return null
  }, [doc.notices.preserved, doc.notices.unknownTheme, noticeDismissed, t])

  useEffect(() => {
    if (doc.recovered) doc.host.markDirty(true)
  }, [doc])

  const initialJumpDoneRef = useRef(false)
  useEffect(() => {
    if (initialJumpDoneRef.current || initialLocation?.kind !== 'xmind') return
    const targetTab = tabs[initialLocation.sheetIndex] ?? tabs[0]
    if (!targetTab) return
    if (activeKey !== targetTab.key) {
      doc.setActiveSheet(targetTab.key)
      return
    }
    const controller = doc.getController(targetTab.key)
    if (!controller) return
    initialJumpDoneRef.current = true
    if (initialLocation.topicId) {
      const topicId = initialLocation.topicId
      requestAnimationFrame(() => {
        controller.focusTopic(topicId)
      })
    }
  }, [doc, tabs, activeKey, activeController, initialLocation])

  const requireSelectedTopic = (): string | null => {
    if (selectedTopicId) return selectedTopicId
    doc.host.showToast(t('mindmapSelectTopicFirst'))
    return null
  }

  const handleFit = () => {
    activeController?.zoomFit()
  }

  const handleAddSheet = () => {
    const nextNum = tabs.length + 1
    const created = doc.session.addSheet({
      title: t('mindmapSheetDefaultName', { n: nextNum }),
      rootTitle: t('mindmapCentralTopic'),
    })
    doc.setActiveSheet(created.key)
  }

  const handleRenameSheet = (key: string, title: string) => {
    doc.session.renameSheet(key, title)
  }

  const handleDeleteSheet = (key: string) => {
    const idx = doc.session.indexOf(key)
    const res = doc.session.deleteSheet(key)
    if (!res.ok) return
    const nextTabs = doc.session.tabs()
    const nextTab = nextTabs[Math.min(idx, nextTabs.length - 1)]
    if (nextTab) doc.setActiveSheet(nextTab.key)
  }

  const handleDeleteSelected = () => {
    if (!activeController) return
    if (selection.kind === 'boundary') {
      activeController.removeBoundary(selection.id)
      return
    }
    if (selection.kind === 'summary') {
      void activeController.removeSummary(selection.id)
      return
    }
    if (selectedIds.length > 0) {
      void activeController.removeTopics(selectedIds)
    }
  }

  const canDeleteSelected =
    selection.kind === 'boundary' ||
    selection.kind === 'summary' ||
    (selectedTopic !== null && !selectedTopic.isRoot)

  const editBarItems: EditBarItem[] = [
    {
      id: 'add-child',
      label: t('mindmapAddChild'),
      icon: <IconMindmapChild size={iconPx('m')} />,
      showLabel: isTablet,
      disabled: !selectedTopic,
      testId: 'mindmap-bar-add-child',
      onPress: () => {
        const id = requireSelectedTopic()
        if (id) activeController?.addChild(id)
      },
    },
    {
      id: 'add-sibling',
      label: t('mindmapAddSibling'),
      icon: <IconMindmapSibling size={iconPx('m')} />,
      showLabel: isTablet,
      disabled: !selectedTopic || selectedTopic.isRoot,
      testId: 'mindmap-bar-add-sibling',
      onPress: () => {
        if (selectedTopic && !selectedTopic.isRoot) activeController?.addSibling(selectedTopic.id)
      },
    },
    {
      id: 'edit-title',
      label: t('mindmapEditTopic'),
      icon: <IconEdit size={iconPx('m')} />,
      showLabel: isTablet,
      disabled: !selectedTopic,
      testId: 'mindmap-bar-edit-title',
      onPress: () => activeController?.beginEdit(),
    },
    {
      id: 'delete',
      label: t('mindmapDelete'),
      icon: <IconMindmapTrash size={iconPx('m')} />,
      showLabel: isTablet,
      disabled: !canDeleteSelected,
      testId: 'mindmap-bar-delete',
      onPress: handleDeleteSelected,
    },
    {
      id: 'theme-layout',
      kind: 'disclosure',
      expanded: panel === 'theme',
      label: t('mindmapThemeLayout'),
      icon: <IconMindmapTheme size={iconPx('m')} />,
      showLabel: isTablet,
      testId: 'mindmap-bar-theme',
      onPress: () => setPanel((prev) => (prev === 'theme' ? 'none' : 'theme')),
    },
    {
      id: 'note',
      label: t('mindmapNote'),
      icon: <IconMemo size={iconPx('m')} />,
      showLabel: isTablet,
      disabled: !selectedTopic,
      testId: 'mindmap-bar-note',
      onPress: () => {
        const id = requireSelectedTopic()
        if (id) doc.requestTopicSheet('note', id, false)
      },
    },
  ]

  const editBarTrailing: EditBarItem[] = [
    {
      id: 'insert',
      kind: 'disclosure',
      expanded: insertOpen,
      label: t('insertPanel'),
      icon: <IconPlus size={iconPx('m')} />,
      showLabel: isTablet,
      testId: 'mindmap-bar-insert',
      onPress: () => setInsertOpen((prev) => !prev),
    },
    {
      id: 'format',
      kind: 'disclosure',
      expanded: panel === 'format',
      label: t('mindmapFormatTitle'),
      icon: <IconTextFormat size={iconPx('m')} />,
      showLabel: isTablet,
      testId: 'mindmap-bar-format',
      onPress: () => setPanel((prev) => (prev === 'format' ? 'none' : 'format')),
    },
  ]

  const insertTiles: ActionTile[] = [
    {
      id: 'note',
      label: t('mindmapNote'),
      icon: <IconMemo size={iconPx('m')} />,
      disabled: !selectedTopic,
      testId: 'mindmap-insert-note',
      onPress: () => {
        setInsertOpen(false)
        const id = requireSelectedTopic()
        if (id) doc.requestTopicSheet('note', id, false)
      },
    },
    {
      id: 'label',
      label: t('mindmapLabel'),
      icon: <IconMindmapLabel size={iconPx('m')} />,
      disabled: !selectedTopic,
      testId: 'mindmap-insert-label',
      onPress: () => {
        setInsertOpen(false)
        const id = requireSelectedTopic()
        if (id) doc.requestTopicSheet('label', id, false)
      },
    },
    {
      id: 'link',
      label: t('mindmapLink'),
      icon: <IconMindmapLink size={iconPx('m')} />,
      disabled: !selectedTopic,
      testId: 'mindmap-insert-link',
      onPress: () => {
        setInsertOpen(false)
        const id = requireSelectedTopic()
        if (id) doc.requestTopicSheet('link', id, false)
      },
    },
    {
      id: 'picture',
      label: selectedTopic?.hasPicture ? t('mindmapPictureReplace') : t('mindmapPicture'),
      icon: <IconImage size={iconPx('m')} />,
      disabled: !selectedTopic,
      testId: 'mindmap-insert-picture',
      onPress: () => {
        setInsertOpen(false)
        const id = requireSelectedTopic()
        if (id && activeController) {
          void attachPictureToTopic(doc, activeController, id).then((ok) => {
            if (ok) doc.notifyMapState()
          })
        }
      },
    },
    ...(selectedTopic?.hasPicture
      ? [
          {
            id: 'remove-picture',
            label: t('mindmapPictureRemove'),
            icon: <IconMindmapTrash size={iconPx('m')} />,
            testId: 'mindmap-insert-remove-picture',
            onPress: () => {
              setInsertOpen(false)
              activeController?.removePicture(selectedTopic.id)
              doc.notifyMapState()
            },
          } satisfies ActionTile,
        ]
      : []),
    {
      id: 'summary',
      label: t('mindmapSummary'),
      icon: <IconMindmapSummary size={iconPx('m')} />,
      disabled: !selectedTopic || selectedTopic.isRoot,
      testId: 'mindmap-insert-summary',
      onPress: () => {
        setInsertOpen(false)
        activeController?.addSummary()
        doc.notifyMapState()
      },
    },
    {
      id: 'boundary',
      label: t('mindmapBoundary'),
      icon: <IconMindmapBoundary size={iconPx('m')} />,
      disabled: !selectedTopic || selectedTopic.isRoot,
      testId: 'mindmap-insert-boundary',
      onPress: () => {
        setInsertOpen(false)
        activeController?.addBoundary()
        doc.notifyMapState()
      },
    },
  ]

  const quickActions: EditorQuickActionItem[] = [
    {
      id: 'undo',
      label: t('undo'),
      onPress: () => {
        activeController?.undo()
      },
    },
    {
      id: 'redo',
      label: t('redo'),
      onPress: () => {
        activeController?.redo()
      },
    },
  ]

  const viewTools: EditorQuickActionItem[] = [
    {
      id: 'fitWidth',
      label: t('mindmapZoomFit'),
      shortLabel: t('mindmapFitShort'),
      icon: <IconFitWidth size={iconPx('s')} />,
      showLabel: true,
      onPress: handleFit,
      testId: 'mindmap-view-fit',
    },
    {
      id: 'present',
      label: t('mindmapPresent'),
      shortLabel: t('mindmapPresent'),
      icon: <IconMindmapPresent size={iconPx('s')} />,
      showLabel: true,
      onPress: enterPresent,
      testId: 'mindmap-view-present',
    },
  ]

  const moreItems: EditorQuickActionItem[] = [
    ...(isEdit
      ? [
          {
            id: 'mindmap-theme-layout',
            label: t('mindmapThemeLayout'),
            icon: <IconMindmapTheme size={iconPx('m')} />,
            section: 'document' as const,
            onPress: () => setPanel('theme'),
          },
        ]
      : []),
    {
      id: 'mindmap-fold-all',
      label: t('mindmapFoldAll'),
      icon: <IconMindmapFoldAll size={iconPx('m')} />,
      section: 'document',
      onPress: () => activeController?.setAllFolded(true),
    },
    {
      id: 'mindmap-unfold-all',
      label: t('mindmapUnfoldAll'),
      icon: <IconMindmapUnfoldAll size={iconPx('m')} />,
      section: 'document',
      onPress: () => activeController?.setAllFolded(false),
    },
    {
      id: 'mindmap-present-start',
      label: t('mindmapPresentStart'),
      icon: <IconMindmapPresent size={iconPx('m')} />,
      section: 'document',
      onPress: enterPresent,
    },
    {
      id: 'mindmap-save-png',
      label: t('mindmapSavePng'),
      icon: <IconImage size={iconPx('m')} />,
      section: 'file',
      onPress: () => void doc.exportArtifact('png', 'save'),
    },
    {
      id: 'mindmap-save-svg',
      label: t('mindmapSaveSvg'),
      icon: <IconImage size={iconPx('m')} />,
      section: 'file',
      onPress: () => void doc.exportArtifact('svg', 'save'),
    },
    {
      id: 'mindmap-save-md',
      label: t('mindmapSaveMarkdown'),
      icon: <IconFileText size={iconPx('m')} />,
      section: 'file',
      onPress: () => void doc.exportArtifact('md', 'save'),
    },
  ]

  return (
    <EditorShell
      {...frame}
      aiEnabled={false}
      keyboardLockable={false}
      showDefaultEditToolbar={false}
      noticeBanner={frame.noticeBanner ?? openNoticeText}
      onDismissNotice={frame.noticeBanner ? frame.onDismissNotice : () => setNoticeDismissed(true)}
      quickActions={quickActions}
      viewTools={viewTools}
      moreItems={moreItems}
      onFitToWidth={handleFit}
    >
      <div className="mindmap-stage" data-editor="mindmap" data-testid="mindmap-workspace">
        {isTablet && isEdit && (
          <EditBar
            label={t('editToolsGroup')}
            items={[...editBarItems, ...editBarTrailing]}
            edge="top"
            testId="mindmap-tablet-toolbar"
          />
        )}

        {painterActive && (
          <InlineNotice
            message={t('mindmapPainterOnce')}
            action={
              <Button
                variant="ghost"
                onClick={() => activeController?.endFormatPainter()}
                data-testid="mindmap-painter-done-btn"
              >
                {t('mindmapPainterDone')}
              </Button>
            }
            testId="mindmap-painter-notice"
          />
        )}

        {state.exporting && (
          <InlineNotice message={t('mindmapExportWorking')} testId="mindmap-export-notice" />
        )}

        <div className="mindmap-body-row">
          <div
            ref={canvasColRef}
            className={presentOpen ? 'mindmap-present-overlay' : 'mindmap-canvas-column'}
            role={presentOpen ? 'dialog' : undefined}
            aria-modal={presentOpen ? true : undefined}
            aria-label={presentOpen ? t('mindmapPresent') : undefined}
            style={
              presentOpen && presentGround
                ? ({ '--mm-ground': presentGround } as CSSProperties)
                : undefined
            }
            data-testid={presentOpen ? 'mindmap-present-overlay' : undefined}
          >
            <MindmapCanvas
              doc={doc}
              activeSheetKey={activeKey}
              editable={canvasEditable}
              onCanvasTap={
                presentOpen
                  ? () => {
                      setPresentChromeVisible((prev) => {
                        const next = !prev
                        if (next) schedulePresentChromeHide()
                        return next
                      })
                    }
                  : undefined
              }
            />
            <QuickAddBar
              controller={activeController}
              containerRef={canvasColRef}
              version={state.version}
              visible={canvasEditable}
            />
            {!presentOpen && (
              <MindmapSheetSwitcher
                tabs={tabs}
                activeKey={activeKey}
                editable={isEdit}
                onSelect={(key) => doc.setActiveSheet(key)}
                onAdd={handleAddSheet}
                onRename={handleRenameSheet}
                onDelete={handleDeleteSheet}
              />
            )}
            <MindmapPresentChrome
              open={presentOpen}
              visible={presentChromeVisible}
              overlayRef={canvasColRef}
              sheetIndex={activeSheetIndex}
              sheetCount={tabs.length}
              onPrevSheet={() => stepPresentSheet(-1)}
              onNextSheet={() => stepPresentSheet(1)}
              onFit={() => {
                handleFit()
                schedulePresentChromeHide()
              }}
              onClose={exitPresent}
            />
          </div>

          {dockedPanel && isEdit && panel === 'format' && (
            <FormatSheet
              open
              docked
              controller={activeController}
              version={state.version}
              onClose={() => setPanel('none')}
              onChanged={() => doc.notifyMapState()}
            />
          )}

          {dockedPanel && isEdit && panel === 'theme' && (
            <ThemeLayoutSheet
              open
              docked
              controller={activeController}
              version={state.version}
              onClose={() => setPanel('none')}
              onChanged={() => doc.notifyMapState()}
            />
          )}
        </div>

        {!isTablet && isEdit && (
          <EditBar
            label={t('editToolsGroup')}
            items={editBarItems}
            trailing={editBarTrailing}
            aboveKeyboard
            testId="mindmap-phone-toolbar"
          />
        )}
      </div>

      {!dockedPanel && (
        <FormatSheet
          open={isEdit && panel === 'format'}
          docked={false}
          controller={activeController}
          version={state.version}
          onClose={() => setPanel('none')}
          onChanged={() => doc.notifyMapState()}
        />
      )}

      {!dockedPanel && (
        <ThemeLayoutSheet
          open={isEdit && panel === 'theme'}
          docked={false}
          controller={activeController}
          version={state.version}
          onClose={() => setPanel('none')}
          onChanged={() => doc.notifyMapState()}
        />
      )}

      <Sheet
        open={isEdit && insertOpen}
        title={t('insertPanel')}
        closeLabel={t('cancel')}
        onClose={() => setInsertOpen(false)}
        initialDetent="auto"
        testId="mindmap-insert-sheet"
      >
        <ActionTiles items={insertTiles} />
      </Sheet>

      <ShareExportSheet
        open={state.shareSheetOpen}
        doc={doc}
        onClose={() => doc.closeShareSheet()}
      />

      <TopicFieldSheets
        doc={doc}
        controller={activeController}
        request={state.topicRequest}
        onClose={() => doc.closeTopicSheet()}
        onChanged={() => doc.notifyMapState()}
      />

      <Sheet
        open={state.deleteConfirm !== null}
        title={t('mindmapDeleteHiddenTitle')}
        closeLabel={t('cancel')}
        onClose={() => state.deleteConfirm?.resolve(false)}
        initialDetent="auto"
        testId="mindmap-delete-hidden-sheet"
      >
        {state.deleteConfirm && (
          <div className="mindmap-field-sheet">
            <p className="mindmap-field-hint">
              {t('mindmapDeleteHiddenBody', { count: state.deleteConfirm.count })}
            </p>
            <StickyActions>
              <Button variant="ghost" onClick={() => state.deleteConfirm?.resolve(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => state.deleteConfirm?.resolve(true)}
                data-testid="mindmap-delete-hidden-ok"
              >
                {t('mindmapDelete')}
              </Button>
            </StickyActions>
          </div>
        )}
      </Sheet>
    </EditorShell>
  )
}
