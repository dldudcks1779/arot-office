/**
 * The spreadsheet grid screen (lazy chunk: Univer and the reused PC grid
 * modules load only when a workbook opens). The grid itself belongs to the
 * document (`SheetsGridAccess.grid`): this view builds it on first mount,
 * attaches it while mounted and detaches it after (the settings screen), and
 * the document's `dispose()` tears it down.
 */
import { useEffect, useRef, useState } from 'react'
import { ThemeService } from '@univerjs/core'
import type { Lang } from '@genoffice/i18n'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { MobileTheme } from '@genoffice/mobile-bridge/transport'
import { Sheet } from '../../../components/Sheet'
import { Button, useFloatingReporter } from '../../../ds'
import { isResolvedThemeDark, useNativeSystemDark } from '../../../theme'
import { tFor } from '../../../../../../sheets/src/renderer/i18n/locale'
import type { EditorHost } from '../../editorKind'
import type { OpenedSheetsWorkbook } from '../session'
import type { SheetsGridAccess } from '../workspace/slots'
import type { FullLoadPrompt } from '../toolbar/runRibbon'
import { revealHit, revealReference } from '../toolbar/find'
import { CellMenuSheet } from './CellMenuSheet'
import { FormulaKeyboardBar } from './FormulaKeyboardBar'
import { HeaderMenuSheet } from './HeaderMenuSheet'
import { SheetSwitcher } from './SheetSwitcher'
import { applyFreeze } from './ViewMenuSheet'
import { installAiSheetReveal } from './aiSheetReveal'
import { selectCellForMenu } from './cellMenu'
import { installFloatingReports } from './floatingReports'
import { selectHeaderLine, type HeaderAxis } from './headerMenu'
import { createMobileGrid, type MobileGrid } from './mobileGrid'
import { pcFullLoad } from './pcGridModules'
import { showRuleWait } from './ruleWaitToast'
import { toastUnlessStatus } from '../journal/statusLines'
import '../sheets.css'
import './grid.css'

export interface SheetsGridHandle {
  freeze(kind: 'row' | 'column' | 'none'): void
  undo(): void
  redo(): void
  resetZoom(): void
  /** Goes to a reference (`B12`, `Sheet!B2:D9`); false when there is no such place. */
  showReference(reference: string): boolean
}

export interface SheetsGridViewProps {
  readonly opened: OpenedSheetsWorkbook
  readonly host: EditorHost
  readonly mode: DocumentMode
  readonly lang: Lang
  readonly theme: MobileTheme
  readonly onEnterEdit: () => void
  readonly editingCell: boolean
  readonly onCellEditing: (editing: boolean) => void
  readonly access: SheetsGridAccess
  readonly initialLocation?: DocumentJumpTarget
}

export default function SheetsGridView({
  opened,
  host,
  mode,
  lang,
  theme,
  onEnterEdit,
  editingCell,
  onCellEditing,
  access,
  initialLocation,
}: SheetsGridViewProps) {
  const slotRef = useRef<HTMLDivElement | null>(null)
  const [formulaOpen, setFormulaOpen] = useState(false)
  const [headerMenu, setHeaderMenu] = useState<HeaderAxis | null>(null)
  const [cellMenuOpen, setCellMenuOpen] = useState(false)
  const [fullLoadPrompt, setFullLoadPrompt] = useState<FullLoadPrompt | null>(null)
  // The grid is built in the effect below; this re-renders the bars around it once it is.
  const [grid, setGrid] = useState<MobileGrid | null>(access.grid)
  const onEnterEditRef = useRef(onEnterEdit)
  onEnterEditRef.current = onEnterEdit
  const nativeSystemDark = useNativeSystemDark()
  const darkMode = isResolvedThemeDark(theme, nativeSystemDark)
  const darkModeRef = useRef(darkMode)
  darkModeRef.current = darkMode
  const initialJumpRef = useRef(initialLocation?.kind === 'sheet' ? initialLocation : null)

  useEffect(() => {
    let grid = access.grid
    if (!grid) {
      grid = createMobileGrid({
        lang,
        darkMode: darkModeRef.current,
        onMessage: (message) => console.info('[sheets]', message),
        onEditRequestInView: () => onEnterEditRef.current(),
        onCellEditing,
        onEdited: () => {
          host.markDirty(true)
          host.contentChanged()
        },
        onEditHeld: () =>
          host.showToast({ message: host.translate('sheetsSaveBusy'), tone: 'error' }),
        // Gate refusals; a desktop status line that comes this way stays out of the toasts.
        onNotice: toastUnlessStatus((message) => host.showToast(message)),
        // kept on the screen while the save waits, with the way out; gone when the wait ends
        onRuleWait: (message, stop) => showRuleWait(host, message, stop),
        onHeaderLongPress: (axis, index, wasSelected) => {
          const live = access.grid
          if (!live) return
          setCellMenuOpen(false)
          selectHeaderLine(live.runtime, axis, index, wasSelected)
          setHeaderMenu(axis)
        },
        onCellMenu: (row, column, wasSelected) => {
          const live = access.grid
          if (!live) return
          setHeaderMenu(null)
          selectCellForMenu(live.runtime, row, column, wasSelected)
          setCellMenuOpen(true)
        },
      })
      access.grid = grid
      const created = grid
      void grid.load(opened.file).then(() => {
        const jump = initialJumpRef.current
        if (!jump || access.grid !== created) return
        initialJumpRef.current = null
        const workbook = created.runtime.univerAPI.getActiveWorkbook()
        if (!workbook) return
        const sheets = workbook.getSheets()
        const targetSheet =
          sheets.find((s) => s.getSheetName() === jump.sheetName) ??
          sheets[jump.sheetIndex] ??
          sheets[0]
        if (!targetSheet) return
        revealHit(
          created.runtime,
          created.lazyWorkbookRef,
          {
            sheetId: targetSheet.getSheetId(),
            row: Math.max(0, jump.row),
            column: Math.max(0, jump.col),
            matchedText: null,
            isFormula: false,
            rawValue: null,
          },
          () => {},
        )
      })
    }
    const slot = slotRef.current
    if (slot) {
      grid.element.style.position = ''
      grid.element.style.inset = ''
      grid.element.style.visibility = ''
      slot.appendChild(grid.element)
      grid.relayout()
    }
    const live = grid
    setGrid(live)
    access.handle = {
      freeze: (kind) => applyFreeze(live.runtime, kind),
      undo: () => void live.runtime.univerAPI.undo(),
      redo: () => void live.runtime.univerAPI.redo(),
      showReference: (reference) => revealReference(live.runtime, live.lazyWorkbookRef, reference),
      resetZoom: () => live.runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.zoom(1),
    }
    return () => {
      access.handle = null
      // Detach only: the grid lives as long as the document (back from settings re-attaches it).
      live.element.remove()
    }
  }, [opened, host, access, lang, onCellEditing])

  const reporter = useFloatingReporter()
  useEffect(() => (grid ? installFloatingReports(grid, reporter) : undefined), [grid, reporter])
  useEffect(() => (grid ? installAiSheetReveal(grid) : undefined), [grid])

  // Keep the persistent Univer grid's darkMode synced when switching theme in Settings or OS night mode.
  useEffect(() => {
    if (!grid) return
    const apply = () => {
      const nextDark = isResolvedThemeDark(theme, nativeSystemDark)
      const themeService = grid.runtime.univer.__getInjector().get(ThemeService)
      themeService.setDarkMode(nextDark)
    }
    apply()
    if (theme !== 'system' || typeof nativeSystemDark === 'boolean') return
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener?.('change', apply)
    return () => mq.removeEventListener?.('change', apply)
  }, [grid, theme, nativeSystemDark])

  useEffect(() => {
    access.grid?.setViewMode(mode === 'view')
    if (mode === 'view') setHeaderMenu(null)
  }, [access, mode])

  return (
    <div
      className="m-sheets-stage"
      data-testid="sheets-stage"
      data-formula-visible={formulaOpen || editingCell ? '' : undefined}
      data-cell-editing={editingCell ? '' : undefined}
    >
      <div ref={slotRef} className="m-sheets-slot" />
      {grid && (
        <SheetSwitcher
          runtime={grid.runtime}
          mode={mode}
          lang={lang}
          formulaOpen={formulaOpen}
          onToggleFormula={() => setFormulaOpen((open) => !open)}
        />
      )}
      {editingCell && grid && <FormulaKeyboardBar grid={grid} lang={lang} />}
      {grid && (
        <HeaderMenuSheet
          runtime={grid.runtime}
          axis={mode === 'edit' ? headerMenu : null}
          lang={lang}
          onClose={() => setHeaderMenu(null)}
        />
      )}
      {grid && (
        <CellMenuSheet
          open={cellMenuOpen}
          grid={grid}
          mode={mode}
          lang={lang}
          onClose={() => setCellMenuOpen(false)}
          onOpenPanel={(panel) => access.openPanel?.(panel)}
          onFullLoadPrompt={setFullLoadPrompt}
          onMessage={toastUnlessStatus((message) => host.showToast(message))}
        />
      )}
      {grid && fullLoadPrompt && (
        <Sheet
          open
          title={tFor(lang, 'appFullLoadFilterTitle')}
          closeLabel={tFor(lang, 'appDialogCancel')}
          onClose={() => setFullLoadPrompt(null)}
          testId="sheets-cell-full-load-sheet"
        >
          <div className="m-sheets-cell-full-load">
            <p className="m-sheets-cell-full-load-body">
              {tFor(
                lang,
                fullLoadPrompt === 'ask' ? 'appFullLoadFilterBody' : 'appFullLoadTooLarge',
              )}
            </p>
            <div className="m-sheets-cell-full-load-actions">
              <Button variant="ghost" onClick={() => setFullLoadPrompt(null)}>
                {tFor(lang, 'appDialogCancel')}
              </Button>
              {fullLoadPrompt === 'ask' && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setFullLoadPrompt(null)
                    let announced = false
                    void pcFullLoad
                      .startFullLoad(grid.runtime, grid.lazyWorkbookRef, (message) => {
                        if (announced) return
                        announced = true
                        host.showToast(message)
                      })
                      .then(() => host.showToast(host.translate('sheetsToolbarFullLoaded')))
                      .catch((error: unknown) =>
                        host.showToast({ message: String(error), tone: 'error' }),
                      )
                  }}
                  data-testid="sheets-cell-full-load-start"
                >
                  {tFor(lang, 'appFullLoadStart')}
                </Button>
              )}
            </div>
          </div>
        </Sheet>
      )}
    </div>
  )
}
