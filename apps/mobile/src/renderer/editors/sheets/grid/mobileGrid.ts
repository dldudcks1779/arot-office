import type { Lang } from '@genoffice/i18n'
import { DeviceInputEventType } from '@univerjs/engine-render'
import type { WorkbookFile } from '../../../../../../sheets/src/shared/desktop-api'
import { disposeFormulaStreamHold } from '../../../../../../sheets/src/renderer/formula-stream-hold'
import { setModuleLang } from '../../../../../../sheets/src/renderer/i18n/locale'
import {
  applyUniverLocale,
  univerLocaleFor,
} from '../../../../../../sheets/src/renderer/univer-locales'
import type {
  LazyWorkbookState,
  UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'
import { createMobileUniver, installDesktopFormulaBar } from './createMobileUniver'
import { commitOpenCell, univerCellEditing } from './commitCell'
import { createCompositionTracker } from './composition'
import { createEditHold, type EditHold } from './editHold'
import { installExcelCompat } from './excelCompat'
import { installFormulaBarSync } from './formulaBarSync'
import { installPinchZoom } from './pinchZoom'
import { installSheetWheelScroll } from './wheelScroll'
import { installConditionalFormatPaint } from './conditionalFormatPaint'
import { installViewportStreaming, openLazyWorkbookOnPhone } from './lazyWorkbook'
import { pcUniverSync } from './pcGridModules'
import { installNoAutoFillOptions } from './autoFillOptions'
import { installSheetPictures } from './sheetPictures'
import { installEditJournal } from '../journal/editJournal'
import { installEditReveal } from './editReveal'
import { installGestureLayer } from './gestureLayer'
import { installProtectionGuard, type ProtectionGuard } from './protectionGuard'
import { installValidationStop } from './validationStop'
import { installViewModeGuard } from './viewModeGuard'
import { holdKeyboardDuringLoad, installKeyboardOnlyWhileEditing } from './keyboardHold'
import { installIosTyping } from './iosTyping'
import type { HeaderAxis } from './headerMenu'
import { translateMobile } from '../../../i18n'

/**
 * Adds localized accessible names to Univer's Name Box input and dropdown toggle
 * (`[data-u-comp="defined-name"]`), which ship without aria-labels in Univer 0.25.1.
 */
function installNameBoxA11y(container: HTMLElement, lang: Lang): () => void {
  const boxLabel = translateMobile(lang, 'sheetsNameBox')
  const dropdownLabel = translateMobile(lang, 'sheetsNameBoxDropdown')
  const apply = () => {
    const definedName = container.querySelector('[data-u-comp="defined-name"]')
    if (!definedName) return
    const input = definedName.querySelector('input')
    if (input && !input.getAttribute('aria-label')) {
      input.setAttribute('aria-label', boxLabel)
    }
    const toggle = definedName.querySelector('a')
    if (toggle) {
      if (!toggle.getAttribute('role')) toggle.setAttribute('role', 'button')
      if (!toggle.getAttribute('aria-label')) toggle.setAttribute('aria-label', dropdownLabel)
      if (!toggle.getAttribute('title')) toggle.setAttribute('title', dropdownLabel)
      if (!toggle.hasAttribute('tabindex')) toggle.setAttribute('tabindex', '0')
    }
  }
  apply()
  if (typeof MutationObserver === 'undefined') return () => {}
  const observer = new MutationObserver(apply)
  observer.observe(container, { childList: true, subtree: true })
  return () => observer.disconnect()
}

export interface MobileGridOptions {
  readonly lang: Lang
  readonly darkMode: boolean
  /** Engine and load messages (the desktop shows them in its status bar). */
  readonly onMessage: (message: string) => void
  /** A cell edit was asked for while the document is in view mode. */
  readonly onEditRequestInView: () => void
  /** The cell editor opened or closed (the keyboard bar follows it). */
  readonly onCellEditing: (editing: boolean) => void
  /** An edit went into the journal (`pending`: the journal's size). */
  readonly onEdited?: (pending: number) => void
  /** An edit was refused because a save runs. */
  readonly onEditHeld?: () => void
  /** An edit gate refused a command (the desktop's status-bar text). */
  readonly onNotice?: (message: string) => void
  /**
   * A save waits for a data-validation rule's answer: `message` says so, `stop` ends the save unsaved.
   * Returns what takes it off the screen.
   */
  readonly onRuleWait?: (message: string, stop: () => void) => () => void
  /** A long press on a row or column header in edit mode (the line menu). */
  readonly onHeaderLongPress?: (axis: HeaderAxis, index: number, wasSelected: boolean) => void
  /** A long press or right-click on a cell (opens our CellMenuSheet). */
  readonly onCellMenu?: (row: number, column: number, wasSelected: boolean) => void
}

/**
 * One workbook's grid. The element Univer renders into outlives the React
 * view: the view attaches it while it is mounted and detaches it after
 * (the settings screen), so the grid is not rebuilt.
 */
export interface MobileGrid {
  readonly element: HTMLElement
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { current: LazyWorkbookState | null }
  /** Holds the edits while a save runs. */
  readonly edits: EditHold
  /** What a protected sheet refuses. */
  readonly protection: Pick<ProtectionGuard, 'refusal'>
  /** True while a save runs or a data-validation answer is pending (PR #734). */
  isBusy(): boolean
  /** Surfaces the busy refusal notice matching `isBusy()`. */
  refuseBusy(): void
  /** The last refusal's notice since this was asked. */
  takeNotice(): string | null
  /** iOS is in the middle of typing into the editor's input, which must keep its focus (iosTyping.ts). */
  typing(): boolean
  load(file: WorkbookFile): Promise<void>
  setViewMode(view: boolean): void
  /** Re-measure after the element moved or the viewport changed size. */
  relayout(): void
  dispose(): void
}

let liveGrid: MobileGrid | null = null

/**
 * The app keeps one document open. The document's `dispose()` tears its grid
 * down; a new grid still replaces a leftover one, so two never run at once.
 */
export function createMobileGrid(options: MobileGridOptions): MobileGrid {
  liveGrid?.dispose()
  setModuleLang(options.lang)
  const element = document.createElement('div')
  element.className = 'm-sheets-grid-host'
  element.dataset.testid = 'sheets-grid'
  // Univer measures its container at start; it is parked in the page until the view adopts it.
  element.style.position = 'fixed'
  element.style.inset = '0'
  element.style.visibility = 'hidden'
  document.body.appendChild(element)
  // before Univer, whose shortcuts listen on the window too
  const iosTyping = installIosTyping()
  const runtime = createMobileUniver({ container: element, darkMode: options.darkMode })
  iosTyping.attach(runtime)
  // Sheet plugins start with the first workbook unit, and the installers below
  // resolve their services; the desktop boots on a blank workbook the same way
  // (loadWorkbookSkeleton disposes it when the file arrives).
  runtime.univerAPI.createWorkbook({})
  const formulaBar = installDesktopFormulaBar(runtime)
  // The mobile conditional-format UI registers its render controller without ever building it, so a
  // file's rules would load and never paint; this installs the same cell-content interceptor.
  const conditionalFormatPaint = installConditionalFormatPaint(runtime)
  const formulaBarSync = installFormulaBarSync(runtime)
  const disposeNameBoxA11y = installNameBoxA11y(element, options.lang)
  const lazyWorkbookRef: { current: LazyWorkbookState | null } = { current: null }
  const disposeCompat = installExcelCompat(runtime, lazyWorkbookRef)
  void applyUniverLocale(runtime, options.lang)
  const disposeStreaming = installViewportStreaming(runtime, lazyWorkbookRef, options.onMessage)
  const disposePinch = installPinchZoom(element, runtime)
  const disposeWheel = installSheetWheelScroll(element, runtime)
  // The rendered sheet's pictures, read-only (decision 0194 narrowed: no charts or shapes).
  const pictures = installSheetPictures(runtime, lazyWorkbookRef)
  // Univer's desktop fill-options button: off screen and too small on the phone.
  const disposeAutoFillOptions = installNoAutoFillOptions(runtime)
  let lastNotice: string | null = null
  const notice = (message: string) => {
    lastNotice = message
    options.onNotice?.(message)
  }
  const disposeJournal = installEditJournal(runtime, lazyWorkbookRef, {
    ...(options.onEdited ? { onRecorded: options.onEdited } : {}),
    onMessage: (message) => notice(message),
    onStatus: options.onMessage,
  })

  let viewMode = true
  const api = runtime.univerAPI
  const composition = createCompositionTracker()
  const openCell = univerCellEditing(runtime)
  const validation = installValidationStop(runtime, {
    notify: notice,
    // languages Univer ships no texts for read English there
    fallback: () =>
      options.lang === 'en' || univerLocaleFor(options.lang)
        ? null
        : translateMobile(options.lang, 'sheetsValidationRefused'),
    keepTyped: (place, take) => openCell.keepTyped(place, take, composition),
    workbookState: () => lazyWorkbookRef.current,
  })
  // While a rule's answer is out the workbook takes no edit, as while a save runs: nothing can come
  // between the value and its taking back. The ways on are the answer and Stop.
  const busy = () => edits.held() || validation.waiting()
  const refuseBusy = () => {
    if (validation.waiting()) notice(translateMobile(options.lang, 'sheetsValidationPendingEdit'))
    else options.onEditHeld?.()
  }
  const edits = createEditHold(
    async () => {
      let stop = () => {}
      const stopped = new Promise<void>((resolve) => {
        stop = () => {
          // the answers still out are only told when they come; the edits go on
          validation.abandon()
          resolve()
        }
      })
      // shown only when the answer is not there at once
      let hide = () => {}
      const shown = setTimeout(() => {
        if (!validation.waiting()) return
        const message = translateMobile(options.lang, 'sheetsValidationChecking')
        hide = options.onRuleWait?.(message, stop) ?? hide
      })
      try {
        return (
          (await commitOpenCell(openCell, composition, stopped)) &&
          (await validation.settled(stopped))
        )
      } finally {
        clearTimeout(shown)
        hide()
      }
    },
    () => validation.settled(),
  )
  const viewGuard = installViewModeGuard(runtime, {
    initialView: viewMode,
    held: busy,
    onHeld: refuseBusy,
  })
  // the open editor keeps its text: Enter does not close it over a write that would be refused
  const beforeEditEnd = api.addEvent(api.Event.BeforeSheetEditEnd, (params) => {
    if (!validation.waiting()) return
    params.cancel = true
    refuseBusy()
  })
  let cellEditing = false
  const gestures = installGestureLayer(element, runtime, {
    isViewMode: () => viewMode,
    isCellEditing: () => cellEditing,
    onHeaderLongPress: (axis, index, wasSelected) =>
      options.onHeaderLongPress?.(axis, index, wasSelected),
    onCellLongPress: (row, column, wasSelected) => options.onCellMenu?.(row, column, wasSelected),
  })
  const disposeReveal = installEditReveal(runtime, element)
  const protection = installProtectionGuard(runtime, {
    getState: () => lazyWorkbookRef.current,
    isViewMode: () => viewMode,
    notify: notice,
  })
  const beforeEdit = api.addEvent(api.Event.BeforeSheetEditStart, (params) => {
    // Univer reads two quick presses as a double click even when the first
    // was a swipe; only a judged double tap opens the editor (spec 2.8-1).
    if (params.eventType === DeviceInputEventType.Dblclick && !gestures.acceptsDoubleTap()) {
      params.cancel = true
      return
    }
    if (busy()) {
      params.cancel = true
      refuseBusy()
      return
    }
    if (!viewMode) return
    params.cancel = true
    options.onEditRequestInView()
  })
  const keyboard = installKeyboardOnlyWhileEditing(() => cellEditing)
  const editStarted = api.addEvent(api.Event.SheetEditStarted, () => {
    cellEditing = true
    keyboard.editingStarted(!iosTyping.typing())
    options.onCellEditing(true)
  })
  const editEnded = api.addEvent(api.Event.SheetEditEnded, () => {
    cellEditing = false
    iosTyping.finish()
    options.onCellEditing(false)
  })

  let disposed = false
  let quietFocus: { end(): void } | null = null
  const grid: MobileGrid = {
    element,
    runtime,
    lazyWorkbookRef,
    edits,
    protection,
    isBusy: busy,
    refuseBusy,
    takeNotice() {
      const taken = lastNotice
      lastNotice = null
      return taken
    },
    typing: iosTyping.typing,
    async load(file) {
      quietFocus?.end()
      const quiet = holdKeyboardDuringLoad(element, () => cellEditing)
      quietFocus = quiet
      // the previous file's pictures go with its workbook (a save reopens the saved file here)
      pictures.clear()
      await openLazyWorkbookOnPhone(runtime, lazyWorkbookRef, file, options.onMessage)
      // as the desktop's open: after the first window is in
      if (!disposed) pictures.queue()
      if (disposed) quiet.end()
      else quiet.settle()
    },
    setViewMode(view) {
      viewMode = view
      if (!view) {
        viewGuard.setViewMode(false)
        return
      }
      // The open cell edit is kept (as before); the guard closes after it lands.
      void Promise.resolve(api.getActiveWorkbook()?.endEditingAsync(true)).finally(() => {
        if (viewMode) viewGuard.setViewMode(true)
      })
    },
    relayout() {
      window.dispatchEvent(new Event('resize'))
    },
    dispose() {
      if (disposed) return
      disposed = true
      quietFocus?.end()
      iosTyping.dispose()
      composition.dispose()
      keyboard.dispose()
      beforeEdit.dispose()
      beforeEditEnd.dispose()
      protection.dispose()
      validation.dispose()
      openCell.dispose()
      viewGuard.dispose()
      gestures.dispose()
      disposeReveal()
      editStarted.dispose()
      editEnded.dispose()
      disposeWheel()
      disposePinch()
      pictures.dispose()
      disposeAutoFillOptions()
      disposeJournal()
      disposeNameBoxA11y()
      formulaBar.dispose()
      conditionalFormatPaint.dispose()
      formulaBarSync.dispose()
      disposeStreaming()
      disposeCompat()
      pcUniverSync.clearLazyState(lazyWorkbookRef.current)
      lazyWorkbookRef.current = null
      disposeFormulaStreamHold(runtime)
      runtime.univer.dispose()
      element.remove()
      if (liveGrid === grid) liveGrid = null
    },
  }
  liveGrid = grid
  return grid
}
