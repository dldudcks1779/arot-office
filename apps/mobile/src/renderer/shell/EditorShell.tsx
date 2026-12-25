import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react'
import { AiMark } from '@genoffice/ui'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { MobileClient, MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import { mobileAiRunState, subscribeMobileAiRunState } from '../ai/runState'
import { useMobileLocale } from '../i18n'
import { Sheet } from '../components/Sheet'
import { HomePrintIcon, HomeSharePdfIcon } from '../components/icons/home'
import {
  ActionList,
  ActionTiles,
  ChoiceGroup,
  EditBar,
  FloatingRow,
  FloatingTools,
  FloatingVisibilityProvider,
  Icon,
  IconButton,
  iconPx,
  InlineNotice,
  type ActionItem,
  type ActionTile,
  type EditBarButtonItem,
  type FloatingToolItem,
  type IconSize,
} from '../ds'
import {
  DocTypeIcon,
  IconBack,
  IconBold,
  IconCheck,
  IconClose,
  IconEdit,
  IconFileText,
  IconFitWidth,
  IconFlowView,
  IconHeading,
  IconHistory,
  IconImage,
  IconItalic,
  IconKeyboardHide,
  IconList,
  IconLock,
  IconMemo,
  IconNumberedList,
  IconTable,
  IconMore,
  IconPageView,
  IconPlus,
  IconRedo,
  IconSave,
  IconShare,
  IconTextBigger,
  IconTextFormat,
  IconTextSmaller,
  IconUnderline,
  IconUndo,
  IconUnlock,
  type IconProps,
} from '../components/MobileIcons'
import { useBackLayer } from './backStack'
import { useEditorCovered } from './EditorLayer'
import { HeaderTitle } from './HeaderTitle'
import { useInputAccess } from './useInputAccess'
import { useViewportLayout } from './useViewportLayout'

export interface EditorQuickActionItem {
  readonly id: string
  readonly label: string
  readonly onPress: () => void
  /** Drawn instead of the built-in icon for `id` (lets a kind bring its own icons). */
  readonly icon?: ReactNode
  /** A labeled pill for a view tool, text beside the icon in the edit bar. */
  readonly showLabel?: boolean
  /** A tool that is on or off (edit bar and tiles); leave out for a plain action. */
  readonly pressed?: boolean
  /** A tool that opens and closes a panel (edit bar and tiles). */
  readonly expanded?: boolean
  /** Disables the action in the edit bar, app bar, format/insert tiles and the [⋯] rows. */
  readonly disabled?: boolean
  /** Replaces the shell's own test id of the place it is drawn in. */
  readonly testId?: string
  /** Text of the floating pill when it is shorter than `label`, which stays the spoken name. */
  readonly shortLabel?: string
  /** false: a floating view tool that is away for now but keeps its place in the row's sizes. */
  readonly visible?: boolean
  /** A view tool or [⋯] row for windows from 840px ('wide') or below ('narrow') only. */
  readonly only?: 'wide' | 'narrow'
  /** Section placement inside the [⋯] More sheet (defaults to 'document'). */
  readonly section?: 'file' | 'document'
}

/** One quick action inside a paired row in the [⋯] More sheet. */
export interface EditorMorePairAction {
  readonly id: string
  readonly label: string
  readonly active?: boolean
  readonly icon?: ReactNode
  readonly onPress: () => void
}

/** A compact row in [⋯] with a label on the left and paired quick buttons on the right. */
export interface EditorMorePair {
  readonly id: string
  readonly label: string
  readonly section?: 'file' | 'document'
  readonly actions: readonly EditorMorePairAction[]
}

/** One titled group in the format panel ([Aa]). */
export interface EditorFormatGroup {
  readonly id: string
  readonly title: string
  readonly items: readonly EditorQuickActionItem[]
}

/** Hides the on-screen keyboard, including when the focus sits inside the HWP editor frame. */
export function hideKeyboard(): void {
  if (typeof document === 'undefined') return
  const active = document.activeElement
  if (active instanceof HTMLIFrameElement) {
    const inner = active.contentDocument?.activeElement
    if (inner && typeof (inner as HTMLElement).blur === 'function') {
      ;(inner as HTMLElement).blur()
    }
  }
  if (active instanceof HTMLElement) active.blur()
}

function isEditableElement(el: unknown): el is HTMLElement {
  if (!el || typeof el !== 'object') return false
  const node = el as {
    tagName?: string
    isContentEditable?: boolean
    getAttribute?: (name: string) => string | null
    blur?: () => void
  }
  if (typeof node.blur !== 'function') return false
  const tag = node.tagName?.toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'INPUT') return true
  if (node.isContentEditable) return true
  const ce = node.getAttribute?.('contenteditable')
  return ce === '' || ce === 'true'
}

/** Whether a panel is open, kept by its owner outside React. */
export interface EditorPanelOpen {
  get(): boolean
  /** False when it stays as it is for now (a stroke is being written on the page). */
  set(open: boolean): boolean
  subscribe(listener: () => void): () => void
}
const NO_PANEL: EditorPanelOpen = { get: () => false, set: () => false, subscribe: () => () => {} }

/** A panel at the start side of the document on windows from 840px, with a header button. */
export interface EditorStartPanel {
  /** Name of the button and of the panel. */
  readonly label: string
  readonly icon: ReactNode
  /** Read by the shell alone: opening the panel does not draw a long document's pages again. */
  readonly open: EditorPanelOpen
  readonly content: ReactNode
  /** Test id of the button. */
  readonly testId?: string
}

/** What the app bar says about saving (design system 5.2). */
export type EditorSaveState = 'saved' | 'dirty' | 'saving' | 'error'

/** The buttons that open the AI panel: the edit bar's, the floating one, a wide screen's. */
const AI_OPEN_BUTTONS =
  '[data-testid="phone-ai-open-btn"], [data-testid="phone-view-ai-btn"], [data-testid="tablet-ai-toggle"]'

/** Quick action ids that live in the app bar instead of the toolbars. */
const APP_BAR_ACTION_IDS = new Set(['undo', 'redo'])

export interface EditorShellProps {
  /** Asks the device about screen readers and keyboards; without it nothing is known. */
  readonly client?: Pick<MobileClient, 'transport'>
  readonly docTitle: string
  readonly docFormat: MobileDocFormat
  readonly saveState: EditorSaveState
  readonly mode: DocumentMode
  readonly canEdit: boolean
  readonly aiEnabled: boolean
  readonly noticeBanner?: string | null
  /** In place of the button that dismisses the notice. */
  readonly noticeAction?: ReactNode
  readonly onDismissNotice?: () => void
  readonly quickActions: readonly EditorQuickActionItem[]
  /** An editor with its own toolbar can opt out of the shell's edit toolbars. */
  readonly showDefaultEditToolbar?: boolean
  /** Groups for the format panel ([Aa]); a group with id 'insert' moves into the [+] insert sheet. */
  readonly formatGroups?: readonly EditorFormatGroup[]
  /**
   * Optional: the editor holds whether the format sheet is open (an editor may open it itself).
   * Without it the shell keeps that to itself.
   */
  readonly formatOpen?: boolean
  /** Optional: told each time the format sheet should open or close. */
  readonly onFormatOpenChange?: (open: boolean) => void
  /** Explicit items for the [+] insert sheet; defaults to any 'insert' group from `formatGroups`. */
  readonly insertItems?: readonly EditorQuickActionItem[]
  /** Format-specific rows for the More sheet (e.g. Markdown to HWP, Find/Replace). */
  readonly moreItems?: readonly EditorQuickActionItem[]
  /** Inline paired action rows for the More sheet (e.g. Reading view / Page view toggle). */
  readonly morePairs?: readonly EditorMorePair[]
  /** View-mode tools of the document area (page/flow switch, text size, fit width). */
  readonly viewTools?: readonly EditorQuickActionItem[]
  /** Docked beside the document; it steps aside while the AI panel needs its room. */
  readonly startPanel?: EditorStartPanel
  /** Enables the edit-mode keyboard lock toggle; defaults to true for text-centric formats. */
  readonly keyboardLockable?: boolean
  readonly aiPanelContent: ReactNode
  /** Beside the panel's title: the model in use, a new chat. */
  readonly aiPanelHeader?: ReactNode
  /** Whether the AI panel is open, when its owner holds that; else the shell keeps it. */
  readonly aiPanelOpen?: boolean
  readonly onAiPanelOpenChange?: (open: boolean) => void
  /** false: the panel closes to show the document, so the keyboard must not come back with it. */
  readonly aiPanelReturnsFocus?: boolean
  /** A button that opens the AI is being pressed: what is selected now is about to be let go. */
  readonly onAiPress?: () => void
  /** The bar for going through what the AI changed, over the document. */
  readonly aiReview?: ReactNode
  readonly onBack: () => void
  /** [편집]: view -> edit. */
  readonly onEnterEdit: () => void
  /** [완료]: save if needed, then leave edit mode. */
  readonly onDone: () => void
  /** Back in edit mode: leave edit mode without saving (changes stay marked unsaved). */
  readonly onExitEdit: () => void
  readonly onSave: () => void
  /** Absent for read-only kinds without a save function: hides Save As in [⋯]. */
  readonly onSaveAs?: () => void
  readonly onShare: () => void
  /** Absent for formats without PDF export (or PDF documents, where Share already sends PDF). */
  readonly onExportPdf?: () => void
  /** Absent when the editor does not expose PDF printing. */
  readonly onPrint?: () => void
  /** Scoped print/PDF labels (EPUB prints the current chapter; Sheets prints the active sheet). */
  readonly printScope?: 'document' | 'chapter' | 'sheet'
  readonly onFitToWidth: () => void
  readonly onOpenBackups: () => void
  readonly children: ReactNode
}

const ACTION_ICONS: Readonly<Record<string, ComponentType<IconProps>>> = {
  undo: IconUndo,
  redo: IconRedo,
  bold: IconBold,
  italic: IconItalic,
  underline: IconUnderline,
  heading: IconHeading,
  list: IconList,
  bulletList: IconList,
  numberedList: IconNumberedList,
  insertTable: IconTable,
  memos: IconMemo,
  image: IconImage,
  fontSmaller: IconTextSmaller,
  fontBigger: IconTextBigger,
  flowView: IconFlowView,
  pageView: IconPageView,
  fitWidth: IconFitWidth,
}

/** The shell's own icon for a known action id, or null (the caller then shows the text). */
function actionIcon(id: string, size: IconSize = 'm'): ReactNode {
  const Drawn = ACTION_ICONS[id]
  return Drawn ? <Drawn size={iconPx(size)} /> : null
}

/** Plain marks for the [⋯] rows that come without an icon (file rows never get a logo). */
function plainRowIcon(id: string): ReactNode {
  switch (id) {
    case 'docCheck':
      return <IconCheck size={iconPx('m')} />
    case 'markdownToHwp':
    case 'webExportHwp':
    case 'webExportDocx':
    case 'webExportOdt':
      return <IconFileText size={iconPx('m')} />
    case 'docx-find':
      return (
        <Icon size="m">
          <circle cx="11" cy="11" r="6.5" />
          <line x1="16" y1="16" x2="20.5" y2="20.5" />
        </Icon>
      )
    default:
      return (
        <Icon size="m">
          <circle cx="12" cy="12" r="8.5" />
          <line x1="8.5" y1="12" x2="15.5" y2="12" />
        </Icon>
      )
  }
}

/** Every [⋯] row has an icon: the item's own, the shell's for its id, else a neutral mark. */
function rowIcon(item: EditorQuickActionItem): ReactNode {
  return item.icon ?? actionIcon(item.id) ?? plainRowIcon(item.id)
}

/** One id for a view tool, floating or in the wide header. */
const viewToolTestId = (item: EditorQuickActionItem) => item.testId ?? `view-tool-${item.id}`

/** A quick action as an edit bar button: plain, on/off or opening a panel. */
function barItem(item: EditorQuickActionItem): EditBarButtonItem {
  const base = {
    id: item.id,
    label: item.label,
    icon: item.icon ?? actionIcon(item.id),
    showLabel: item.showLabel,
    onPress: item.onPress,
    disabled: item.disabled,
    testId: item.testId,
  }
  if (item.expanded !== undefined) return { ...base, kind: 'disclosure', expanded: item.expanded }
  if (item.pressed !== undefined) return { ...base, kind: 'toggle', pressed: item.pressed }
  return base
}

/** A quick action as a tile of the format or insert sheet. */
function sheetTile(item: EditorQuickActionItem): ActionTile {
  return {
    id: item.id,
    label: item.label,
    icon: item.icon ?? actionIcon(item.id),
    onPress: item.onPress,
    pressed: item.pressed,
    expanded: item.expanded,
    disabled: item.disabled,
    testId: item.testId,
  }
}

export function EditorShell({
  client,
  docTitle,
  docFormat,
  saveState,
  mode,
  canEdit,
  aiEnabled,
  noticeBanner,
  noticeAction,
  onDismissNotice,
  quickActions,
  showDefaultEditToolbar = true,
  formatGroups = [],
  formatOpen: formatOpenProp,
  onFormatOpenChange,
  insertItems,
  moreItems = [],
  morePairs = [],
  viewTools = [],
  startPanel,
  keyboardLockable,
  aiPanelContent,
  aiPanelHeader,
  aiPanelOpen,
  onAiPanelOpenChange,
  aiPanelReturnsFocus = true,
  onAiPress,
  aiReview,
  onBack,
  onEnterEdit,
  onDone,
  onExitEdit,
  onSave,
  onSaveAs,
  onShare,
  onExportPdf,
  onPrint,
  printScope = 'document',
  onFitToWidth,
  onOpenBackups,
  children,
}: EditorShellProps) {
  const { t } = useMobileLocale()
  const { isTablet, windowClass, keyboardInsetPx } = useViewportLayout()
  const inputAccess = useInputAccess(client)
  const aiRun = useSyncExternalStore(subscribeMobileAiRunState, mobileAiRunState, mobileAiRunState)
  const aiBusy = aiEnabled && aiRun.running
  const sheetId = useId()
  const covered = useEditorCovered()
  const stageRef = useRef<HTMLElement | null>(null)
  const [aiOpenOwn, setAiOpenOwn] = useState(false)
  const aiOpen = aiPanelOpen ?? aiOpenOwn
  const onAiPanelOpenChangeRef = useRef(onAiPanelOpenChange)
  onAiPanelOpenChangeRef.current = onAiPanelOpenChange
  const setAiOpen = useCallback((open: boolean) => {
    setAiOpenOwn(open)
    onAiPanelOpenChangeRef.current?.(open)
  }, [])
  const [moreOpen, setMoreOpen] = useState(false)
  const [formatOpenOwn, setFormatOpenOwn] = useState(false)
  const formatOpen = formatOpenProp ?? formatOpenOwn
  const formatOpenRef = useRef(formatOpen)
  formatOpenRef.current = formatOpen
  const onFormatOpenChangeRef = useRef(onFormatOpenChange)
  onFormatOpenChangeRef.current = onFormatOpenChange
  const setFormatOpen = useCallback((open: boolean) => {
    setFormatOpenOwn(open)
    if (open !== formatOpenRef.current) onFormatOpenChangeRef.current?.(open)
  }, [])
  const [insertOpen, setInsertOpen] = useState(false)
  const [keyboardLocked, setKeyboardLocked] = useState(false)
  const keyboardOpen = keyboardInsetPx > 0
  const isHwpFamily = docFormat === 'hwp' || docFormat === 'hwpx'
  const isEdit = mode === 'edit'
  const canLockKeyboard =
    canEdit &&
    (keyboardLockable ??
      (isHwpFamily || docFormat === 'md' || docFormat === 'txt' || docFormat === 'html'))

  // Nothing floats under the settings; the AI panel asks nothing there.
  useEffect(() => {
    if (!covered) return
    setAiOpen(false)
    setMoreOpen(false)
    setFormatOpen(false)
    setInsertOpen(false)
  }, [covered, setAiOpen, setFormatOpen])

  // Reset edit-only panels and keyboard lock when returning to view mode.
  useEffect(() => {
    if (!isEdit) {
      setFormatOpen(false)
      setInsertOpen(false)
      setKeyboardLocked(false)
    }
  }, [isEdit, setFormatOpen])

  // Prevent the soft keyboard from popping up while scrolling/reviewing in edit mode.
  useEffect(() => {
    if (!isEdit || !keyboardLocked) return
    hideKeyboard()
    const stage = stageRef.current
    if (!stage) return

    const savedInputModes = new Map<HTMLElement, string | null>()
    const cleanups: Array<() => void> = []

    const lockRoot = (root: ParentNode, eventTarget: EventTarget) => {
      const editables = root.querySelectorAll<HTMLElement>(
        'textarea, input, [contenteditable=""], [contenteditable="true"]',
      )
      for (const el of editables) {
        if (!savedInputModes.has(el)) {
          savedInputModes.set(el, el.getAttribute('inputmode'))
        }
        el.setAttribute('inputmode', 'none')
      }
      const onFocusIn = (event: Event) => {
        if (isEditableElement(event.target)) {
          event.target.blur()
        }
      }
      eventTarget.addEventListener('focusin', onFocusIn, true)
      cleanups.push(() => eventTarget.removeEventListener('focusin', onFocusIn, true))
    }

    lockRoot(stage, stage)

    const frames = stage.querySelectorAll('iframe')
    for (const frame of frames) {
      const lockFrame = () => {
        try {
          const doc = frame.contentDocument
          if (doc) lockRoot(doc, doc)
        } catch {
          // Cross-origin frame: ignore.
        }
      }
      lockFrame()
      frame.addEventListener('load', lockFrame)
      cleanups.push(() => frame.removeEventListener('load', lockFrame))
    }

    return () => {
      for (const cleanup of cleanups) cleanup()
      for (const [el, prev] of savedInputModes) {
        if (prev === null) el.removeAttribute('inputmode')
        else el.setAttribute('inputmode', prev)
      }
    }
  }, [isEdit, keyboardLocked])

  // Back order (design system 5.11): sheets close first (they register later),
  // then edit mode ends, then the editor screen closes.
  useBackLayer(true, onBack)
  useBackLayer(isEdit, onExitEdit)

  // below 1200px the AI panel leaves no room for a second one beside the document
  const startAside = aiEnabled && aiOpen && windowClass !== 'large'
  const startOpen = startPanel?.open ?? NO_PANEL
  const startWanted = useSyncExternalStore(startOpen.subscribe, startOpen.get)
  const startShown = isTablet && startWanted && !startAside
  const startPanelId = `${sheetId}-start`
  const startButtonRef = useRef<HTMLButtonElement | null>(null)
  const startPanelRef = useRef<HTMLElement | null>(null)
  const enterStartPanel = useRef(false)
  const startPanelFocused = useRef(false)
  const toggleStartPanel = (byKeyboard: boolean) => {
    if (!startOpen.set(!startShown)) return
    // it comes after the document in reading order: whoever goes by that order is taken there
    enterStartPanel.current = !startShown && (byKeyboard || inputAccess.screenReader === true)
    if (startAside) setAiOpen(false)
  }
  // the focus goes into the panel with whoever needs that, and never gets lost with it
  useLayoutEffect(() => {
    const panel = startPanelRef.current
    if (startShown && panel && enterStartPanel.current) {
      const target =
        panel.querySelector<HTMLElement>('[aria-current]') ??
        panel.querySelector<HTMLElement>('button')
      target?.focus({ preventScroll: true })
    } else if (!startShown && startPanelFocused.current) {
      startPanelFocused.current = false
      startButtonRef.current?.focus()
    }
    enterStartPanel.current = false
  }, [startShown])

  const barActions = quickActions.filter((item) => APP_BAR_ACTION_IDS.has(item.id))
  const toolActions = quickActions.filter((item) => !APP_BAR_ACTION_IDS.has(item.id))

  // Separate insert actions into their own [+] sheet while keeping [Aa] focused on formatting.
  const styleFormatGroups = formatGroups.filter((group) => group.id !== 'insert')
  const effectiveInsertItems =
    insertItems ??
    formatGroups.filter((group) => group.id === 'insert').flatMap((group) => group.items)

  const toggleInsertSheet = () => {
    if (!insertOpen) setFormatOpen(false)
    setInsertOpen(!insertOpen)
  }

  const toggleFormatSheet = () => {
    if (!formatOpen) setInsertOpen(false)
    setFormatOpen(!formatOpen)
  }

  const otherWidth = isTablet ? 'narrow' : 'wide'
  const shownViewTools = viewTools.filter((item) => item.only !== otherWidth)

  // Split [⋯] More sheet into Document tools and File actions.
  const shownMoreItems = moreItems.filter((item) => item.only !== otherWidth)
  const docMoreItems = shownMoreItems.filter((item) => item.section !== 'file')
  const fileMoreItems = shownMoreItems.filter((item) => item.section === 'file')
  const docMorePairs = morePairs.filter((pair) => pair.section !== 'file')
  const fileMorePairs = morePairs.filter((pair) => pair.section === 'file')
  const hasDocSection = docMorePairs.length > 0 || docMoreItems.length > 0 || isHwpFamily

  const saveLabel =
    saveState === 'saving'
      ? t('saveStateSaving')
      : saveState === 'error'
        ? t('saveStateFailed')
        : saveState === 'dirty'
          ? t('saveStateDirty')
          : t('saveStateSaved')
  const saveActionable = saveState === 'dirty' || saveState === 'error'

  const fromMore = (run: () => void) => () => {
    setMoreOpen(false)
    run()
  }

  const renderMorePair = (pair: EditorMorePair) => (
    <div key={pair.id} className="mobile-menu-pair-row" data-testid={`more-pair-${pair.id}`}>
      <span className="mobile-menu-pair-label" aria-hidden="true">
        {pair.label}
      </span>
      <ChoiceGroup
        label={pair.label}
        layout="pair"
        value={pair.actions.find((action) => action.active)?.id ?? null}
        onChange={(id) => {
          setMoreOpen(false)
          pair.actions.find((action) => action.id === id)?.onPress()
        }}
        options={pair.actions.map((action) => ({
          value: action.id,
          label: action.label,
          icon: action.icon ?? actionIcon(action.id, 's'),
          testId: `more-pair-${pair.id}-${action.id}`,
        }))}
      />
    </div>
  )

  const moreRow = (item: EditorQuickActionItem): ActionItem => ({
    id: item.id,
    icon: rowIcon(item),
    label: item.label,
    disabled: item.disabled,
    testId: item.testId ?? `editor-more-${item.id}`,
    onSelect: fromMore(item.onPress),
  })
  const docRows = docMoreItems.map(moreRow)
  if (isHwpFamily) {
    docRows.push({
      id: 'fitWidth',
      icon: <IconFitWidth size={iconPx('m')} />,
      label: t('fitToWidth'),
      testId: 'editor-fit-width-btn',
      onSelect: fromMore(onFitToWidth),
    })
  }
  const sendRows: ActionItem[] = []
  if (onSaveAs) {
    sendRows.push({
      id: 'saveAs',
      icon: <IconSave size={iconPx('m')} />,
      label: t('saveAs'),
      testId: 'editor-save-as-btn',
      onSelect: fromMore(onSaveAs),
    })
  }
  sendRows.push({
    id: 'share',
    icon: <IconShare size={iconPx('m')} />,
    label: t('share'),
    testId: 'editor-sheet-share-btn',
    onSelect: fromMore(onShare),
  })
  if (onExportPdf) {
    sendRows.push({
      id: 'exportPdf',
      icon: <HomeSharePdfIcon size={iconPx('m')} />,
      label: t(
        printScope === 'chapter'
          ? 'homeExportChapterPdf'
          : printScope === 'sheet'
            ? 'homeExportSheetPdf'
            : 'homeExportPdf',
      ),
      testId: 'editor-export-pdf-btn',
      onSelect: fromMore(onExportPdf),
    })
  }
  if (onPrint) {
    sendRows.push({
      id: 'print',
      icon: <HomePrintIcon size={iconPx('m')} />,
      label: t(
        printScope === 'chapter'
          ? 'homePrintChapter'
          : printScope === 'sheet'
            ? 'homePrintSheet'
            : 'homePrint',
      ),
      testId: 'editor-print-btn',
      onSelect: fromMore(onPrint),
    })
  }
  const fileRows = fileMoreItems.map(moreRow)
  if (isHwpFamily) {
    fileRows.push({
      id: 'backups',
      icon: <IconHistory size={iconPx('m')} />,
      label: t('settingsBackupsSection'),
      testId: 'editor-backups-btn',
      onSelect: fromMore(onOpenBackups),
    })
  }

  // Edit bar: the quick actions, then the sheets, the keyboard and AI at the end.
  const toolItems = toolActions.map(barItem)
  const sheetItems: EditBarButtonItem[] = []
  if (effectiveInsertItems.length > 0) {
    sheetItems.push({
      id: 'insertPanel',
      kind: 'disclosure',
      label: t('insertPanel'),
      icon: <IconPlus size={iconPx('m')} />,
      expanded: insertOpen,
      controls: insertOpen ? `${sheetId}-insert` : undefined,
      onPress: toggleInsertSheet,
      testId: isTablet ? 'tablet-insert-panel-btn' : 'insert-panel-btn',
    })
  }
  if (styleFormatGroups.length > 0) {
    sheetItems.push({
      id: 'formatPanel',
      kind: 'disclosure',
      label: t('formatPanel'),
      icon: <IconTextFormat size={iconPx('m')} />,
      expanded: formatOpen,
      controls: formatOpen ? `${sheetId}-format` : undefined,
      onPress: toggleFormatSheet,
      testId: isTablet ? 'tablet-format-panel-btn' : 'format-panel-btn',
    })
  }
  const trailingItems: EditBarButtonItem[] = [...sheetItems]
  if (canLockKeyboard) {
    const LockIcon = keyboardLocked ? IconLock : IconUnlock
    trailingItems.push({
      id: 'keyboardLock',
      kind: 'toggle',
      label: keyboardLocked ? t('keyboardUnlock') : t('keyboardLock'),
      icon: <LockIcon size={iconPx('m')} />,
      pressed: keyboardLocked,
      onPress: () => setKeyboardLocked((prev) => !prev),
      testId: 'keyboard-lock-btn',
    })
  }
  if (keyboardOpen && !keyboardLocked) {
    trailingItems.push({
      id: 'hideKeyboard',
      label: t('hideKeyboard'),
      icon: <IconKeyboardHide size={iconPx('m')} />,
      onPress: hideKeyboard,
      testId: 'hide-keyboard-btn',
    })
  }
  if (aiEnabled) {
    trailingItems.push({
      id: 'ai',
      label: t('aiTitle'),
      icon: <AiMark size={iconPx('m')} />,
      tone: 'ai',
      onPress: () => setAiOpen(true),
      testId: 'phone-ai-open-btn',
    })
  }

  // Floating view tools, AI last. The row is judged by this whole set, so a tool that is
  // left out of `items` for a while does not move the page pill.
  const floatingTools: FloatingToolItem[] = shownViewTools.map((item) => ({
    id: item.id,
    label: item.label,
    shortLabel: item.shortLabel,
    icon: item.icon ?? actionIcon(item.id, 'l'),
    showLabel: item.showLabel,
    onPress: item.onPress,
    testId: viewToolTestId(item),
  }))
  if (aiEnabled) {
    floatingTools.push({
      id: 'ai',
      label: t('aiTitle'),
      icon: <AiMark size={iconPx('l')} />,
      tone: 'ai',
      busy: aiBusy,
      busyLabel: t('aiStopOffTitle'),
      onPress: () => setAiOpen(true),
      testId: 'phone-view-ai-btn',
    })
  }
  const away = new Set(shownViewTools.filter((item) => item.visible === false).map(({ id }) => id))

  return (
    <div
      className={isTablet ? 'mobile-shell mobile-shell-tablet' : 'mobile-shell mobile-shell-phone'}
      data-layout={isTablet ? 'tablet' : 'phone'}
      data-mode={mode}
      onPointerDownCapture={(e) => {
        if (!aiOpen && (e.target as Element).closest?.(AI_OPEN_BUTTONS)) onAiPress?.()
      }}
    >
      <header className="mobile-editor-header" data-testid="editor-header">
        <IconButton
          label={t('back')}
          icon={<IconBack size={iconPx('m')} />}
          onClick={onBack}
          data-testid="editor-back-btn"
        />
        {isTablet && startPanel && (
          <IconButton
            ref={startButtonRef}
            label={startPanel.label}
            icon={startPanel.icon}
            pressed={startShown}
            aria-controls={startShown ? startPanelId : undefined}
            onClick={(e) => toggleStartPanel(e.detail === 0)}
            data-testid={startPanel.testId}
          />
        )}

        <div className="mobile-header-title-wrap">
          {!isEdit && <DocTypeIcon format={docFormat} size={20} />}
          <div className="mobile-header-title-stack">
            <HeaderTitle title={docTitle} format={docFormat} />
            {(isEdit || saveActionable || saveState === 'saving') && (
              <button
                type="button"
                className="mobile-save-state"
                data-state={saveState}
                onClick={saveActionable ? onSave : undefined}
                disabled={!saveActionable}
                aria-live="polite"
                data-testid="editor-save-btn"
              >
                <span className="mobile-save-dot" aria-hidden="true" />
                <span className="mobile-save-text">{saveLabel}</span>
              </button>
            )}
          </div>
        </div>

        <div className="mobile-header-actions">
          {isEdit &&
            barActions.map((item) => (
              <IconButton
                key={item.id}
                label={item.label}
                icon={item.icon ?? actionIcon(item.id)}
                disabled={item.disabled}
                onClick={item.onPress}
              />
            ))}
          {isTablet &&
            !isEdit &&
            shownViewTools.map((item) =>
              item.showLabel ? (
                <button
                  key={item.id}
                  type="button"
                  className="mobile-header-view-pill"
                  onClick={item.onPress}
                  aria-label={item.label}
                  title={item.label}
                  data-testid={viewToolTestId(item)}
                >
                  {item.icon ?? actionIcon(item.id)}
                  <span>{item.label}</span>
                </button>
              ) : (
                <IconButton
                  key={item.id}
                  label={item.label}
                  icon={item.icon ?? actionIcon(item.id)}
                  onClick={item.onPress}
                  data-testid={viewToolTestId(item)}
                />
              ),
            )}
          {!isEdit && (
            <IconButton
              label={t('share')}
              icon={<IconShare size={iconPx('m')} />}
              onClick={onShare}
              data-testid="editor-share-btn"
            />
          )}
          {isTablet && aiEnabled && (
            <IconButton
              className="mobile-btn-ai-icon"
              label={t('aiTitle')}
              icon={<AiMark size={iconPx('m')} />}
              pressed={aiOpen}
              onClick={() => setAiOpen(!aiOpen)}
              data-testid="tablet-ai-toggle"
            />
          )}
          {(isEdit || canEdit) && (
            <button
              type="button"
              className="mobile-text-btn"
              onClick={isEdit ? onDone : onEnterEdit}
              data-testid="editor-mode-toggle"
            >
              {isEdit ? <IconCheck size={iconPx('s')} /> : <IconEdit size={iconPx('s')} />}
              <span>{isEdit ? t('switchToView') : t('switchToEdit')}</span>
            </button>
          )}
          <IconButton
            label={t('more')}
            icon={<IconMore size={iconPx('m')} />}
            onClick={() => setMoreOpen(true)}
            data-testid="editor-more-btn"
          />
        </div>
      </header>

      {showDefaultEditToolbar &&
        isTablet &&
        isEdit &&
        (toolItems.length > 0 || sheetItems.length > 0) && (
          <EditBar
            label={t('editToolsGroup')}
            items={[...toolItems, ...sheetItems].map((item) => ({ ...item, showLabel: true }))}
            edge="top"
            testId="tablet-toolbar"
          />
        )}

      {noticeBanner && (
        <InlineNotice
          message={noticeBanner}
          action={
            noticeAction ??
            (onDismissNotice && (
              <IconButton
                label={t('cancel')}
                icon={<IconClose size={iconPx('m')} />}
                onClick={onDismissNotice}
              />
            ))
          }
          testId="editor-notice-banner"
        />
      )}

      <div className="mobile-workspace-row">
        <section
          ref={stageRef}
          className="mobile-editor-stage"
          data-keyboard-locked={isEdit && keyboardLocked ? 'true' : undefined}
          data-start-panel={startPanel && startShown ? 'true' : undefined}
        >
          <FloatingVisibilityProvider
            wide={isTablet}
            editing={isEdit}
            screenReader={inputAccess.screenReader}
            hardwareKeyboard={inputAccess.hardwareKeyboard}
            aiBusy={aiBusy}
          >
            {(visibility) => (
              <FloatingRow wide={isTablet} visibility={visibility}>
                {children}
                {!isTablet && !isEdit && (
                  <FloatingTools
                    label={t('viewToolsGroup')}
                    items={floatingTools.filter((item) => !away.has(item.id))}
                    sizingItems={floatingTools}
                  />
                )}
              </FloatingRow>
            )}
          </FloatingVisibilityProvider>
        </section>

        {/* after the document in reading order, before it on screen (shell.css) */}
        {startPanel && startShown && (
          <aside
            ref={startPanelRef}
            id={startPanelId}
            className="mobile-start-panel"
            aria-label={startPanel.label}
            data-testid="start-panel"
            onFocus={() => {
              startPanelFocused.current = true
            }}
            onBlur={(e) => {
              startPanelFocused.current = e.currentTarget.contains(e.relatedTarget)
            }}
          >
            {startPanel.content}
          </aside>
        )}

        {isTablet && aiEnabled && aiOpen && (
          <aside className="mobile-tablet-ai-dock" data-testid="tablet-ai-dock">
            <header className="mobile-sheet-header">
              <div className="mobile-sheet-title-wrap">
                <AiMark size={iconPx('m')} />
                <h2 className="mobile-sheet-title">{t('aiTitle')}</h2>
              </div>
              {aiPanelHeader}
              <IconButton
                label={t('cancel')}
                icon={<IconClose size={iconPx('m')} />}
                onClick={() => setAiOpen(false)}
              />
            </header>
            {aiPanelContent}
          </aside>
        )}
      </div>

      {showDefaultEditToolbar && !isTablet && isEdit && (
        <EditBar
          label={t('editToolsGroup')}
          items={toolItems}
          trailing={trailingItems}
          aboveKeyboard
          testId="phone-quick-toolbar"
        />
      )}

      {!isTablet && aiEnabled && (
        <Sheet
          open={aiOpen}
          title={t('aiTitle')}
          closeLabel={t('cancel')}
          onClose={() => setAiOpen(false)}
          headerContent={aiPanelHeader}
          returnFocus={aiPanelReturnsFocus}
          // what is written and the answer need the room more than the title does
          headerHidden={keyboardOpen}
          testId="editor-ai-sheet"
        >
          {aiPanelContent}
        </Sheet>
      )}

      {!covered && aiReview}

      <Sheet
        open={isEdit && insertOpen && effectiveInsertItems.length > 0}
        title={t('insertPanel')}
        closeLabel={t('cancel')}
        onClose={() => setInsertOpen(false)}
        modal={false}
        id={`${sheetId}-insert`}
        testId="editor-insert-sheet"
      >
        <div className="mobile-format-panel">
          <ActionTiles
            items={effectiveInsertItems.map((item) => ({
              ...sheetTile(item),
              testId: item.testId ?? `editor-insert-${item.id}`,
              onPress: () => {
                setInsertOpen(false)
                item.onPress()
              },
            }))}
          />
        </div>
      </Sheet>

      <Sheet
        open={isEdit && formatOpen && styleFormatGroups.length > 0}
        title={t('formatPanel')}
        closeLabel={t('cancel')}
        onClose={() => setFormatOpen(false)}
        modal={false}
        id={`${sheetId}-format`}
        testId="editor-format-sheet"
      >
        <div className="mobile-format-panel">
          {styleFormatGroups.map((group) => (
            <section key={group.id} className="mobile-format-group" aria-label={group.title}>
              <h3 className="mobile-format-group-title">{group.title}</h3>
              <ActionTiles items={group.items.map(sheetTile)} />
            </section>
          ))}
        </div>
      </Sheet>

      <Sheet
        open={moreOpen}
        title={t('more')}
        closeLabel={t('cancel')}
        onClose={() => setMoreOpen(false)}
        testId="editor-more-sheet"
      >
        <div className="mobile-menu-stack">
          {hasDocSection && (
            <section
              className="mobile-menu-section"
              aria-label={t('moreSectionDocument')}
              data-testid="more-section-document"
            >
              <h3 className="mobile-menu-section-title">{t('moreSectionDocument')}</h3>
              {docMorePairs.map(renderMorePair)}
              <ActionList items={docRows} />
            </section>
          )}
          {hasDocSection && <hr className="mobile-menu-divider" />}
          <section
            className="mobile-menu-section"
            aria-label={t('moreSectionFile')}
            data-testid="more-section-file"
          >
            <h3 className="mobile-menu-section-title">{t('moreSectionFile')}</h3>
            <ActionList items={sendRows} />
            {fileMorePairs.map(renderMorePair)}
            <ActionList items={fileRows} />
          </section>
        </div>
      </Sheet>
    </div>
  )
}
