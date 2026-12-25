// The spreadsheet under the phone AI sheet (spec B2): when the AI sheet opens over the current
// cell, the grid moves just enough to bring the cell back above the sheet's top edge. It moves
// again when the selection changes or the sheet changes height while open, never for the other
// bottom sheets, and the floating AI button is not left hidden once the sheet has closed.
import { act, useEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UniverRuntime } from '../../sheets/src/renderer/univer-state'
import { Sheet } from '../src/renderer/components/Sheet'
import { FLOATING_TUNING, useFloatingReporter } from '../src/renderer/ds'
import {
  aiSheetRevealDelta,
  installAiSheetReveal,
  type ActiveCellBox,
} from '../src/renderer/editors/sheets/grid/aiSheetReveal'
import {
  installFloatingReports,
  PROGRAM_SCROLL_PARAM,
  READER_SCROLL_COMMAND,
  type GridPlace,
} from '../src/renderer/editors/sheets/grid/floatingReports'
import { REVEAL_MARGIN_PX } from '../src/renderer/editors/sheets/grid/revealCell'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { EditorShell } from '../src/renderer/shell/EditorShell'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('how far the grid moves for the AI sheet', () => {
  const base = { viewTop: 100, panelTop: 600 }

  it('brings a cell hidden below the sheet just above its top edge', () => {
    expect(aiSheetRevealDelta({ ...base, cellTop: 700, cellBottom: 730 })).toBe(
      730 - (600 - REVEAL_MARGIN_PX),
    )
  })

  it('also brings a cell the sheet only partly covers', () => {
    expect(aiSheetRevealDelta({ ...base, cellTop: 580, cellBottom: 610 })).toBe(
      610 - (600 - REVEAL_MARGIN_PX),
    )
  })

  it('leaves a cell that is already in sight', () => {
    expect(aiSheetRevealDelta({ ...base, cellTop: 300, cellBottom: 330 })).toBe(0)
    expect(aiSheetRevealDelta({ ...base, cellTop: 560, cellBottom: 600 - REVEAL_MARGIN_PX })).toBe(
      0,
    )
  })

  it('leaves a cell when the room above the sheet is smaller than the cell', () => {
    // 600 - 8 - 100 = 492 px of room, the cell is 500 px tall
    expect(aiSheetRevealDelta({ ...base, cellTop: 650, cellBottom: 1150 })).toBe(0)
    // a large sheet leaves almost nothing above it
    expect(aiSheetRevealDelta({ viewTop: 100, panelTop: 120, cellTop: 700, cellBottom: 730 })).toBe(
      0,
    )
  })

  it('never moves a cell that is above the view', () => {
    expect(aiSheetRevealDelta({ ...base, cellTop: 40, cellBottom: 70 })).toBe(0)
    expect(aiSheetRevealDelta({ ...base, cellTop: 90, cellBottom: 900 })).toBe(0)
  })

  it('takes the margin it is given', () => {
    expect(aiSheetRevealDelta({ ...base, cellTop: 700, cellBottom: 730, margin: 0 })).toBe(130)
  })
})

type Listener = (params: Record<string, unknown>) => void

/** The events, the relative scroll command and one selected cell of a long sheet. */
function fakeGrid(options: { cellTop?: number; cellHeight?: number; scale?: number } = {}) {
  const listeners = new Map<string, Set<Listener>>()
  const Event = {
    BeforeCommandExecute: 'before',
    CommandExecuted: 'executed',
    Scroll: 'scroll',
    ActiveSheetChanged: 'sheet',
    WorkbookCreated: 'created',
    SelectionChanged: 'selection',
  }
  const emit = (name: string, params: Record<string, unknown> = {}) =>
    listeners.get(name)?.forEach((listener) => listener(params))
  const scale = options.scale ?? 1
  const state = { at: 0, max: 10_000, cellTop: options.cellTop ?? 700 }
  const cellHeight = options.cellHeight ?? 30
  const commands: { id: string; params: Record<string, unknown> }[] = []
  const univerAPI = {
    Event,
    addEvent(name: string, listener: Listener) {
      const set = listeners.get(name) ?? new Set()
      listeners.set(name, set.add(listener))
      return { dispose: () => void set.delete(listener) }
    },
    executeCommand(id: string, params: Record<string, unknown>) {
      commands.push({ id, params })
      emit(Event.BeforeCommandExecute, { id, params })
      if (id === READER_SCROLL_COMMAND) {
        const by = Number(params.offsetY ?? 0) * scale
        state.at = Math.min(state.max, Math.max(0, state.at + by))
      }
      emit(Event.Scroll)
      emit(Event.CommandExecuted, { id, params })
      return Promise.resolve(true)
    },
  }
  const element = document.createElement('div')
  return {
    element,
    state,
    commands,
    runtime: { univerAPI } as unknown as UniverRuntime,
    emit,
    Event,
    place: (): GridPlace => ({ fromStart: state.at, fromEnd: state.max - state.at }),
    count: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
    readCell: (): ActiveCellBox => ({
      top: state.cellTop - state.at,
      bottom: state.cellTop + cellHeight - state.at,
      viewTop: 100,
      scaleY: scale,
    }),
    /** Client px the grid was moved by so far. */
    moved: () => state.at,
    /** The selection moves to a cell whose top is at `top` (client px, unscrolled). */
    select(top: number) {
      state.cellTop = top + state.at
      emit(Event.SelectionChanged)
    },
  }
}

/** The surface's top edge as each stop would put it on a 900 px screen. */
const SURFACE_TOP: Record<string, number> = { medium: 450, large: 60, auto: 500 }

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const top = this.classList.contains('mobile-sheet-surface')
      ? (SURFACE_TOP[this.getAttribute('data-detent') ?? 'medium'] ?? 450)
      : 0
    return {
      top,
      bottom: 900,
      left: 0,
      right: 390,
      x: 0,
      y: top,
      width: 390,
      height: 900 - top,
    }.valueOf() as DOMRect
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

/** Lets the observers and the frame they wait for run. */
async function settle() {
  await act(async () => {
    await Promise.resolve()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  })
}

function Reveal({ grid }: { readonly grid: ReturnType<typeof fakeGrid> }) {
  useEffect(() => installAiSheetReveal(grid, grid.readCell), [grid])
  return null
}

function drawSheets(grid: ReturnType<typeof fakeGrid>, sheets: ReactNode) {
  act(() =>
    root.render(
      <>
        <Reveal grid={grid} />
        {sheets}
      </>,
    ),
  )
}

const aiSheet = (open: boolean, initialDetent?: 'medium' | 'large') => (
  <Sheet
    key="ai"
    open={open}
    title="AI"
    closeLabel="Close"
    onClose={() => {}}
    initialDetent={initialDetent}
    testId="editor-ai-sheet"
  >
    <div />
  </Sheet>
)

const surface = () =>
  document.querySelector<HTMLElement>('[data-testid="editor-ai-sheet"] [role="dialog"]')!

describe('the grid under the AI sheet', () => {
  it('moves the current cell above the sheet once it has opened', async () => {
    const grid = fakeGrid({ cellTop: 700 })
    drawSheets(grid, aiSheet(false))
    await settle()
    expect(grid.commands).toHaveLength(0)
    drawSheets(grid, aiSheet(true))
    await settle()
    expect(grid.moved()).toBe(730 - (450 - REVEAL_MARGIN_PX))
    expect(grid.commands.map((command) => command.id)).toEqual([READER_SCROLL_COMMAND])
  })

  it('asks Univer in unscaled sheet pixels', async () => {
    const grid = fakeGrid({ cellTop: 700, scale: 2 })
    drawSheets(grid, aiSheet(true))
    await settle()
    const delta = 730 - (450 - REVEAL_MARGIN_PX)
    expect(grid.commands[0].params).toEqual({ offsetY: delta / 2, [PROGRAM_SCROLL_PARAM]: true })
    expect(grid.moved()).toBe(delta)
  })

  it('leaves the grid when the current cell is in sight', async () => {
    const grid = fakeGrid({ cellTop: 300 })
    drawSheets(grid, aiSheet(true))
    await settle()
    expect(grid.commands).toHaveLength(0)
  })

  it('moves again when the selection changes while it is open', async () => {
    const grid = fakeGrid({ cellTop: 300 })
    drawSheets(grid, aiSheet(true))
    await settle()
    expect(grid.moved()).toBe(0)
    act(() => grid.select(800))
    await settle()
    expect(grid.moved()).toBe(830 - (450 - REVEAL_MARGIN_PX))
    // a cell already in sight leaves it where it is
    const before = grid.moved()
    act(() => grid.select(200))
    await settle()
    expect(grid.moved()).toBe(before)
  })

  it('ignores the selection while it is closed, and does not go back when it closes', async () => {
    const grid = fakeGrid({ cellTop: 700 })
    drawSheets(grid, aiSheet(true))
    await settle()
    const moved = grid.moved()
    expect(moved).toBeGreaterThan(0)
    drawSheets(grid, aiSheet(false))
    await settle()
    expect(grid.moved()).toBe(moved)
    act(() => grid.select(850))
    await settle()
    expect(grid.moved()).toBe(moved)
    expect(grid.commands).toHaveLength(1)
  })

  it('moves again when the sheet goes from medium to large, unless the cell no longer fits', async () => {
    const grid = fakeGrid({ cellTop: 300 })
    drawSheets(grid, aiSheet(true))
    await settle()
    expect(grid.moved()).toBe(0)
    // the cell is clear of the medium sheet (top 450) but under the large one (top 60) and
    // the room above it (60 - 8 - 100) is less than the cell
    act(() => surface().setAttribute('data-detent', 'large'))
    await settle()
    expect(grid.moved()).toBe(0)
    // back to medium: the cell is in sight again
    act(() => surface().setAttribute('data-detent', 'medium'))
    await settle()
    expect(grid.moved()).toBe(0)
    // a cell under the medium sheet, then the sheet shrinks to its content
    act(() => grid.select(470))
    await settle()
    const medium = grid.moved()
    expect(medium).toBe(500 - (450 - REVEAL_MARGIN_PX))
    act(() => surface().setAttribute('data-detent', 'auto'))
    await settle()
    expect(grid.moved()).toBe(medium)
  })

  it('moves when the sheet grows from a small stop and covers the cell', async () => {
    // in sight above the small stop (top 500), under the medium one (top 450)
    const grid = fakeGrid({ cellTop: 440 })
    drawSheets(grid, aiSheet(true))
    act(() => surface().setAttribute('data-detent', 'auto'))
    await settle()
    expect(grid.moved()).toBe(0)
    act(() => surface().setAttribute('data-detent', 'medium'))
    await settle()
    expect(grid.moved()).toBe(470 - (450 - REVEAL_MARGIN_PX))
  })

  it('waits while the sheet is being dragged', async () => {
    const grid = fakeGrid({ cellTop: 300 })
    drawSheets(grid, aiSheet(true))
    await settle()
    act(() => {
      surface().setAttribute('data-dragging', 'true')
      grid.select(500)
    })
    await settle()
    expect(grid.moved()).toBe(0)
    act(() => surface().removeAttribute('data-dragging'))
    await settle()
    expect(grid.moved()).toBe(530 - (450 - REVEAL_MARGIN_PX))
  })

  it('does nothing for the other bottom sheets', async () => {
    const grid = fakeGrid({ cellTop: 700 })
    drawSheets(
      grid,
      <>
        <Sheet open title="Cell" closeLabel="Close" onClose={() => {}} testId="sheets-cell-menu">
          <div />
        </Sheet>
        <Sheet
          open
          title="Format"
          closeLabel="Close"
          onClose={() => {}}
          modal={false}
          testId="editor-insert-sheet"
        >
          <div />
        </Sheet>
      </>,
    )
    const loose = document.createElement('div')
    loose.setAttribute('role', 'dialog')
    loose.className = 'mobile-sheet-surface'
    document.body.appendChild(loose)
    await settle()
    act(() => grid.select(800))
    await settle()
    expect(grid.commands).toHaveLength(0)
    loose.remove()
  })

  it('lets every listener go when the grid leaves', async () => {
    const grid = fakeGrid({ cellTop: 300 })
    const stop = installAiSheetReveal(grid, grid.readCell)
    expect(grid.count()).toBeGreaterThan(0)
    act(() => root.render(aiSheet(true)))
    await settle()
    stop()
    expect(grid.count()).toBe(0)
    act(() => grid.select(800))
    act(() => surface().setAttribute('data-detent', 'large'))
    await settle()
    expect(grid.commands).toHaveLength(0)
  })

  it('keeps quiet when the grid cannot tell where the cell is', async () => {
    const grid = fakeGrid({ cellTop: 700 })
    const stop = installAiSheetReveal(grid, () => {
      throw new Error('no render unit')
    })
    act(() => root.render(aiSheet(true)))
    await settle()
    expect(grid.commands).toHaveLength(0)
    stop()
  })
})

describe('the floating AI button after the AI sheet', () => {
  function Wired({ grid }: { readonly grid: ReturnType<typeof fakeGrid> }) {
    const reporter = useFloatingReporter()
    useEffect(() => installFloatingReports(grid, reporter, grid.place), [grid, reporter])
    useEffect(() => installAiSheetReveal(grid, grid.readCell), [grid])
    return null
  }

  function draw(grid: ReturnType<typeof fakeGrid>) {
    const noop = () => {}
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <EditorShell
            docTitle="book.xlsx"
            docFormat="xlsx"
            saveState="saved"
            mode="view"
            canEdit
            aiEnabled
            quickActions={[]}
            aiPanelContent={<div />}
            onBack={noop}
            onEnterEdit={noop}
            onDone={noop}
            onExitEdit={noop}
            onSave={noop}
            onShare={noop}
            onFitToWidth={noop}
            onOpenBackups={noop}
          >
            <Wired grid={grid} />
          </EditorShell>
        </MobileLocaleProvider>,
      ),
    )
  }
  const row = () => host.querySelector('.ds-floating-row')!.getAttribute('data-visibility')

  it('is shown again once the sheet that moved the grid has closed', async () => {
    // far enough under the sheet that the move alone would hide the button
    const grid = fakeGrid({ cellTop: 800 })
    draw(grid)
    expect(row()).toBe('shown')
    act(() => host.querySelector<HTMLElement>('[data-testid="phone-view-ai-btn"]')!.click())
    await settle()
    expect(document.querySelector('[data-testid="editor-ai-sheet"]')).not.toBeNull()
    expect(grid.moved()).toBe(830 - (450 - REVEAL_MARGIN_PX))
    act(() =>
      document
        .querySelector<HTMLElement>('[data-testid="editor-ai-sheet"] .mobile-sheet-header button')!
        .click(),
    )
    await settle()
    expect(document.querySelector('[data-testid="editor-ai-sheet"]')).toBeNull()
    expect(row()).toBe('shown')
  })

  it('does not count the move the sheet made toward hiding the button afterwards', async () => {
    // a short move (under the hide distance) that would otherwise stay counted
    const grid = fakeGrid({ cellTop: 430 })
    draw(grid)
    act(() => host.querySelector<HTMLElement>('[data-testid="phone-view-ai-btn"]')!.click())
    await settle()
    const moved = grid.moved()
    expect(moved).toBeGreaterThan(0)
    expect(moved).toBeLessThan(FLOATING_TUNING.hideAfterPx)
    act(() =>
      document
        .querySelector<HTMLElement>('[data-testid="editor-ai-sheet"] .mobile-sheet-header button')!
        .click(),
    )
    await settle()
    // the reader's own push, short of the hide distance by itself
    act(() => {
      void grid.runtime.univerAPI.executeCommand(READER_SCROLL_COMMAND, {
        offsetY: FLOATING_TUNING.hideAfterPx - moved,
      })
    })
    await settle()
    expect(row()).toBe('shown')
  })
})
