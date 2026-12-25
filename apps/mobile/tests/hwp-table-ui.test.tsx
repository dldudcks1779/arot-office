import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type {
  MobileTableActionResult,
  MobileTableState,
} from '../src/renderer/editors/hwpTableModel'

const studio = vi.hoisted(() => ({
  frame: null as HTMLIFrameElement | null,
  commands: vi.fn(async (_cmd: string, _params?: unknown) => {}),
  invoke: vi.fn(async (_plugin: string, _method: string, _args: unknown[]): Promise<unknown> => {
    return null
  }),
  tableState: null as MobileTableState | null,
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    Object.defineProperty(iframe, 'clientWidth', { value: 390, configurable: true })
    Object.defineProperty(iframe, 'clientHeight', { value: 640, configurable: true })
    container.appendChild(iframe)
    const doc = iframe.contentDocument!
    doc.body.innerHTML =
      '<div id="h-ruler"></div>' +
      '<div id="scroll-container"><div id="scroll-content"><canvas></canvas></div></div>'
    studio.frame = iframe
    return {
      element: iframe,
      chrome: { set: async () => {} },
      commands: {
        execute: studio.commands,
        context: async () => ({}),
      },
      plugins: { load: async () => {}, invoke: studio.invoke },
      loadFile: async () => {},
      notifySaved: async () => ({ wasDirty: false }),
      exportHwp: async () => new Uint8Array([1, 2, 3]),
      exportHwpx: async () => new Uint8Array([4, 5, 6]),
      exportHwpVerify: async () => ({ pageCountBefore: 1, pageCountAfter: 1, recovered: false }),
      destroy: () => iframe.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async () => ({ free: () => {} }),
  releaseRhwpEngine: () => {},
}))

import { ToastHost, useToast } from '../src/renderer/components/Toast'
import {
  HwpMobileEditor,
  type HwpMobileEditorHandle,
} from '../src/renderer/editors/HwpMobileEditor'
import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

function sampleTableState(patch: Partial<MobileTableState> = {}): MobileTableState {
  return {
    inTable: true,
    row: 1,
    col: 0,
    rowSpan: 1,
    colSpan: 1,
    rowCount: 4,
    colCount: 3,
    isMergedCell: false,
    inCellSelectionMode: false,
    selectionRange: null,
    hasMultiCellSelection: false,
    isNested: false,
    selectionBounds: null,
    ...patch,
  }
}

const settle = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0))
  })
}

function emitTableState(next: MobileTableState | null) {
  studio.tableState = next
  const win = studio.frame?.contentWindow
  if (!win) return
  act(() => {
    win.dispatchEvent(new CustomEvent('ieum:mobile-table-state', { detail: next }))
  })
}

async function mountHwp({
  mode = 'view',
  width = 390,
  lang = 'ko',
  onExitEdit = vi.fn(),
  onDone = vi.fn(),
}: {
  mode?: 'view' | 'edit'
  width?: number
  lang?: 'ko' | 'en'
  onExitEdit?: () => void
  onDone?: () => void
} = {}) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  const session: MobileDocSession = {
    sessionId: 's1',
    docKey: 'k1',
    name: 'table.hwpx',
    ext: 'hwpx',
    format: 'hwpx',
    writable: true,
    ephemeral: false,
  }
  const client = {
    readFileBytes: async () => ({ bytesBase64: btoa('PK\x03\x04') }),
  } as unknown as MobileClient
  const opened = await hwpEditorKind.open({ session, client, isUntitled: false })
  const noop = () => {}
  let showToastRef:
    ((req: Parameters<ReturnType<typeof useToast>['showToast']>[0]) => void) | null = null
  let dismissToastRef: ((id?: string) => void) | null = null
  let lastToastAction: (() => void) | null = null
  const started = opened.start({
    client,
    markDirty: noop,
    updateSession: noop,
    setNotice: noop,
    showToast: (req) => {
      lastToastAction = typeof req === 'string' ? null : (req.action?.onPress ?? null)
      showToastRef?.(req)
    },
    dismissToast: (id: string) => dismissToastRef?.(id),
    contentChanged: noop,
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (name) => name,
    windowClass: () => (width >= 840 ? 'expanded' : width >= 600 ? 'medium' : 'compact'),
  })

  function Harness({ curMode }: { curMode: 'view' | 'edit' }) {
    const { toast, showToast, dismissToast } = useToast()
    showToastRef = showToast
    dismissToastRef = dismissToast
    const Workspace = started.Workspace
    return (
      <BackStackProvider>
        <MobileLocaleProvider lang={lang}>
          <Workspace
            frame={{
              docTitle: 'table.hwpx',
              docFormat: 'hwpx',
              saveState: 'saved',
              mode: curMode,
              canEdit: true,
              aiEnabled: false,
              aiPanelContent: null,
              onBack: noop,
              onEnterEdit: noop,
              onDone,
              onExitEdit,
              onSave: noop,
              onShare: noop,
              onOpenBackups: noop,
            }}
            mode={curMode}
            canEdit
            lang={lang}
            theme="light"
          />
          <ToastHost toast={toast} onDismiss={dismissToast} />
        </MobileLocaleProvider>
      </BackStackProvider>
    )
  }

  const renderMode = (curMode: 'view' | 'edit') =>
    act(() => {
      root.render(<Harness curMode={curMode} />)
    })

  renderMode(mode)
  await settle()
  return { renderMode, onExitEdit, onDone, started, getLastToastAction: () => lastToastAction }
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  studio.tableState = null
  studio.commands.mockClear()
  studio.invoke.mockImplementation(async (_plugin, method, args) => {
    if (method === 'readMobileTableState') return studio.tableState
    if (method === 'mobileTableAction') {
      const req = args[0] as { action: string; scope?: string }
      if (req.action === 'enterCellSelect') {
        studio.tableState = sampleTableState({
          inCellSelectionMode: true,
          selectionRange: { startRow: 1, startCol: 0, endRow: 1, endCol: 0 },
          selectionBounds: { left: 20, top: 100, right: 140, bottom: 160 },
        })
        return { ok: true, state: studio.tableState } satisfies MobileTableActionResult
      }
      if (req.action === 'exitCellSelect') {
        studio.tableState = sampleTableState({
          inCellSelectionMode: false,
          selectionRange: null,
          hasMultiCellSelection: false,
          selectionBounds: null,
        })
        return { ok: true, state: studio.tableState } satisfies MobileTableActionResult
      }
      if (req.action === 'selectScope' && req.scope === 'row') {
        studio.tableState = sampleTableState({
          inCellSelectionMode: true,
          hasMultiCellSelection: true,
          selectionRange: { startRow: 1, startCol: 0, endRow: 1, endCol: 2 },
          selectionBounds: { left: 20, top: 100, right: 320, bottom: 160 },
        })
        return { ok: true, state: studio.tableState } satisfies MobileTableActionResult
      }
      if (req.action === 'deleteTable') {
        studio.tableState = null
        return { ok: true, state: null } satisfies MobileTableActionResult
      }
      if (req.action === 'equalWidth') {
        return {
          ok: false,
          reason: 'merged_boundary',
          state: studio.tableState,
        } satisfies MobileTableActionResult
      }
      return { ok: true, state: studio.tableState } satisfies MobileTableActionResult
    }
    return null
  })
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  studio.frame = null
  studio.tableState = null
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('HWP mobile table structure UI', () => {
  it('never shows table button, sheet, or cell handles in view mode (decision 0193)', async () => {
    await mountHwp({ mode: 'view', width: 390 })
    emitTableState(sampleTableState({ inCellSelectionMode: true }))
    await settle()

    expect(host.querySelector('[data-item="tableStructure"]')).toBeNull()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).toBeNull()
    expect(host.querySelector('[data-testid="hwp-cell-selection"]')).toBeNull()
  })

  it('shows [표] button in edit mode inside a table and hides it when leaving the table or exiting edit', async () => {
    const { renderMode } = await mountHwp({ mode: 'edit', width: 390 })
    expect(host.querySelector('[data-item="tableStructure"]')).toBeNull()

    emitTableState(sampleTableState())
    await settle()
    const tableBtn = host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')
    expect(tableBtn).not.toBeNull()
    expect(tableBtn?.getAttribute('aria-expanded')).toBe('false')

    act(() => tableBtn!.click())
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="hwp-table-dock"]')).toBeNull()
    expect(tableBtn?.getAttribute('aria-expanded')).toBe('true')

    // Leaving table closes sheet and hides button
    emitTableState(null)
    await settle()
    expect(host.querySelector('[data-item="tableStructure"]')).toBeNull()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).toBeNull()

    // Re-enter table, open sheet, then switch back to view mode -> sheet closes
    emitTableState(sampleTableState())
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).not.toBeNull()

    renderMode('view')
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).toBeNull()
  })

  it('renders a 360px right docked panel on >= 840px and a bottom sheet on 820px', async () => {
    // 840px wide -> docked right panel
    await mountHwp({ mode: 'edit', width: 900 })
    emitTableState(sampleTableState())
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-dock"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).toBeNull()

    // Unmount and test 820px (medium) -> centered bottom sheet
    act(() => root.unmount())
    root = createRoot(host)
    await mountHwp({ mode: 'edit', width: 820 })
    emitTableState(sampleTableState())
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="hwp-table-dock"]')).toBeNull()
  })

  it('puts the keyboard away when the sheet opens, and leaves the typing alone beside the docked panel', async () => {
    const typing = () => {
      const doc = studio.frame!.contentDocument!
      const input = doc.createElement('textarea')
      doc.body.appendChild(input)
      input.focus()
      expect(doc.activeElement).toBe(input)
      return () => doc.activeElement === input
    }
    const openTable = () =>
      act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())

    await mountHwp({ mode: 'edit', width: 390 })
    emitTableState(sampleTableState())
    await settle()
    const onPhone = typing()
    openTable()
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).not.toBeNull()
    expect(onPhone()).toBe(false)

    act(() => root.unmount())
    root = createRoot(host)
    await mountHwp({ mode: 'edit', width: 900 })
    emitTableState(sampleTableState())
    await settle()
    const onTablet = typing()
    openTable()
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-dock"]')).not.toBeNull()
    expect(onTablet()).toBe(true)
  })

  it('enforces back-stack order: split sheet -> table sheet -> cell selection -> edit exit', async () => {
    const onExitEdit = vi.fn()
    await mountHwp({ mode: 'edit', width: 390, onExitEdit })
    emitTableState(sampleTableState())
    await settle()

    // Open table sheet
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).not.toBeNull()

    // Turn on cell selection
    act(() =>
      host
        .querySelector<HTMLButtonElement>('[data-testid="hwp-table-cell-select-toggle"]')!
        .click(),
    )
    await settle()
    expect(host.querySelector('[data-testid="hwp-cell-selection"]')).not.toBeNull()

    // Open split sheet
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="hwp-table-split"]')!.click())
    await settle()
    expect(host.querySelector('[data-testid="hwp-cell-split-sheet"]')).not.toBeNull()

    // Back 1: closes split sheet
    act(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await settle()
    expect(host.querySelector('[data-testid="hwp-cell-split-sheet"]')).toBeNull()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).not.toBeNull()

    // Back 2: closes table sheet (cell selection remains + floating menu appears)
    act(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await settle()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).toBeNull()
    expect(host.querySelector('[data-testid="hwp-cell-selection"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="hwp-cell-selection-menu"]')).not.toBeNull()

    // Back 3: exits cell selection
    act(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await settle()
    expect(host.querySelector('[data-testid="hwp-cell-selection"]')).toBeNull()
    expect(onExitEdit).not.toHaveBeenCalled()

    // Back 4: exits edit mode
    act(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await settle()
    expect(onExitEdit).toHaveBeenCalledTimes(1)
  })

  it('validates split sheet 1x1 disable, merged cell toggle visibility, and multi-cell hint', async () => {
    await mountHwp({ mode: 'edit', width: 390 })
    // Single regular cell: merge-first switch hidden
    emitTableState(sampleTableState({ isMergedCell: false }))
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="hwp-table-split"]')!.click())
    await settle()
    expect(host.querySelector('[data-testid="hwp-split-merge-first"]')).toBeNull()

    // Decrease cols from 2 -> 1 => 1x1 disables Apply button
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="hwp-split-cols-dec"]')!.click())
    await settle()
    expect(host.querySelector<HTMLButtonElement>('[data-testid="hwp-split-apply"]')?.disabled).toBe(
      true,
    )

    // Increase rows to 2 => Apply enabled again
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="hwp-split-rows-inc"]')!.click())
    await settle()
    expect(host.querySelector<HTMLButtonElement>('[data-testid="hwp-split-apply"]')?.disabled).toBe(
      false,
    )

    // Single merged cell shows merge-first switch
    emitTableState(sampleTableState({ rowSpan: 2, isMergedCell: true }))
    await settle()
    expect(host.querySelector('[data-testid="hwp-split-merge-first"]')).not.toBeNull()
  })

  it('deletes table immediately without confirm dialog and shows 8s undo toast, and toasts equalize refusal', async () => {
    await mountHwp({ mode: 'edit', width: 390 })
    emitTableState(sampleTableState())
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()

    // Equalize refusal shows error toast
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="hwp-table-equal-width"]')!.click(),
    )
    await settle()
    const errToast = host.querySelector('[data-testid="mobile-toast"]')
    expect(errToast?.getAttribute('data-tone')).toBe('error')
    expect(errToast?.textContent).toContain('합친 칸')

    // Delete table immediately without confirm dialog -> shows undo toast
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="hwp-table-delete-table"]')!.click(),
    )
    await settle()
    expect(host.querySelector('[role="alertdialog"]')).toBeNull()
    expect(host.querySelector('[data-testid="hwp-table-sheet"]')).toBeNull()
    const undoToast = host.querySelector('[data-testid="mobile-toast"]')
    expect(undoToast?.textContent).toContain('표를 지웠습니다.')
    const undoBtn = undoToast?.querySelector<HTMLButtonElement>('.mobile-toast-action')
    expect(undoBtn?.textContent).toBe('되돌리기')

    act(() => undoBtn!.click())
    await settle()
    expect(studio.commands).toHaveBeenCalledWith('edit:undo')
  })

  it('dismisses delete-table undo toast and refuses undo when leaving edit mode or after another edit (decision 0193)', async () => {
    const onDone = vi.fn()
    const { renderMode, getLastToastAction } = await mountHwp({ mode: 'edit', width: 390, onDone })
    emitTableState(sampleTableState())
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()

    // Delete table in edit mode -> undo toast appears
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="hwp-table-delete-table"]')!.click(),
    )
    await settle()
    const undoBtn = host.querySelector<HTMLButtonElement>('.mobile-toast-action')
    expect(undoBtn).not.toBeNull()
    const staleUndoPress = getLastToastAction()
    expect(staleUndoPress).not.toBeNull()

    // Press Done and switch to view mode within 8s -> toast must dismiss and undo must NOT run
    const doneBtn = host.querySelector<HTMLButtonElement>('[data-testid="mobile-done-button"]')
    if (doneBtn) {
      act(() => doneBtn.click())
      await settle()
    }
    renderMode('view')
    await settle()

    expect(host.querySelector('[data-testid="mobile-toast"]')).toBeNull()
    // Even if a stale undo callback is invoked directly in view mode, it must not run edit:undo
    act(() => staleUndoPress!())
    await settle()
    expect(studio.commands).not.toHaveBeenCalledWith('edit:undo')

    // Re-enter edit mode, delete another table, then emit an edit inside studio -> toast dismisses
    renderMode('edit')
    await settle()
    emitTableState(sampleTableState())
    await settle()
    act(() => host.querySelector<HTMLButtonElement>('[data-item="tableStructure"]')!.click())
    await settle()
    act(() =>
      host.querySelector<HTMLButtonElement>('[data-testid="hwp-table-delete-table"]')!.click(),
    )
    await settle()
    expect(host.querySelector('[data-testid="mobile-toast"]')).not.toBeNull()
    const afterEditUndo = getLastToastAction()

    // A typing/edit event from studio invalidates the delete-table undo toast even if already dirty
    act(() => {
      studio.frame?.contentWindow?.dispatchEvent(new CustomEvent('ieum:mobile-document-edited'))
    })
    await settle()
    expect(host.querySelector('[data-testid="mobile-toast"]')).toBeNull()
    act(() => afterEditUndo!())
    await settle()
    expect(studio.commands).not.toHaveBeenCalledWith('edit:undo')
  })

  it('routes cell-selection menu merge through handleTableAction so merge failures show an error toast', async () => {
    studio.invoke.mockImplementation(async (_plugin, method, args) => {
      if (method === 'readMobileTableState') return studio.tableState
      if (method === 'mobileTableAction') {
        const req = args[0] as { action: string; scope?: string }
        if (req.action === 'mergeCells') {
          return {
            ok: false,
            reason: 'failed',
            state: studio.tableState,
          } satisfies MobileTableActionResult
        }
        return { ok: true, state: studio.tableState } satisfies MobileTableActionResult
      }
      return null
    })

    await mountHwp({ mode: 'edit', width: 390 })
    emitTableState(
      sampleTableState({
        inCellSelectionMode: true,
        hasMultiCellSelection: true,
        selectionRange: { startRow: 1, startCol: 0, endRow: 1, endCol: 2 },
        selectionBounds: { left: 20, top: 100, right: 320, bottom: 160 },
      }),
    )
    await settle()

    const mergeBtn = host.querySelector<HTMLButtonElement>('[data-testid="hwp-cell-menu-merge"]')
    expect(mergeBtn).not.toBeNull()
    act(() => mergeBtn!.click())
    await settle()

    const errToast = host.querySelector('[data-testid="mobile-toast"]')
    expect(errToast).not.toBeNull()
    expect(errToast?.getAttribute('data-tone')).toBe('error')
  })

  it('rejects mobileTableAction while inputGate is closed, but still allows readMobileTableState', async () => {
    const editorRef = { current: null as HwpMobileEditorHandle | null }
    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <HwpMobileEditor
            ref={editorRef}
            fileName="gate.hwpx"
            documentBytes={new Uint8Array([1, 2, 3])}
            mode="edit"
            canEdit
            lang="ko"
            theme="light"
            onDirty={() => {}}
          />
        </MobileLocaleProvider>,
      )
    })
    await settle()
    studio.tableState = sampleTableState()

    const closed = await editorRef.current!.closeInput()
    expect(closed).not.toBeNull()
    try {
      // Read is allowed while inputGate is closed
      const state = await editorRef.current!.readTableState()
      expect(state).toMatchObject({ inTable: true, rowCount: 4, colCount: 3 })
      // Mutating action is rejected while inputGate is closed
      await expect(
        editorRef.current!.runTableAction({ action: 'insertRowBelow' }),
      ).rejects.toThrow()
    } finally {
      closed!.release()
    }
    // After release, mutating action succeeds
    const after = await editorRef.current!.runTableAction({ action: 'insertRowBelow' })
    expect(after?.ok).toBe(true)
  })
})
