// The spreadsheet on the hiding floating row (design system 5.8): pushing the grid down hides
// the AI button, pushing it back or reaching an end shows it, and moves that are not the
// reader's (find, a resize, another sheet) never hide it. The grid draws its own scrolling, so
// what it reports comes from Univer's commands and scroll state.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, useEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@univerjs/engine-render'
import type { UniverRuntime } from '../../sheets/src/renderer/univer-state'
import { useFloatingReporter } from '../src/renderer/ds'
import {
  installFloatingReports,
  READER_SCROLL_COMMAND,
  viewportPlace,
  type GridPlace,
} from '../src/renderer/editors/sheets/grid/floatingReports'
import { SheetSwitcher } from '../src/renderer/editors/sheets/grid/SheetSwitcher'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { EditorShell } from '../src/renderer/shell/EditorShell'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Listener = (params: Record<string, unknown>) => void

/** The events and the scrolling part of a 10,000 px sheet. */
function fakeGrid(max = 10_000) {
  const listeners = new Map<string, Set<Listener>>()
  const Event = {
    BeforeCommandExecute: 'before',
    CommandExecuted: 'executed',
    Scroll: 'scroll',
    ActiveSheetChanged: 'sheet',
    WorkbookCreated: 'created',
  }
  const univerAPI = {
    Event,
    addEvent(name: string, listener: Listener) {
      const set = listeners.get(name) ?? new Set()
      listeners.set(name, set.add(listener))
      return { dispose: () => void set.delete(listener) }
    },
  }
  const emit = (name: string, params: Record<string, unknown> = {}) =>
    listeners.get(name)?.forEach((listener) => listener(params))
  let at = 0
  const state = { max }
  const element = document.createElement('div')
  return {
    element,
    state,
    runtime: { univerAPI } as unknown as UniverRuntime,
    place: (): GridPlace => ({ fromStart: at, fromEnd: state.max - at }),
    count: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
    emit,
    Event,
    /** A finger (or the glide after it) moves the grid, as Univer does it. */
    push(by: number) {
      emit(Event.BeforeCommandExecute, { id: READER_SCROLL_COMMAND })
      at = Math.min(state.max, Math.max(0, at + by))
      emit(Event.Scroll)
      emit(Event.CommandExecuted, { id: READER_SCROLL_COMMAND })
    },
    /** Find, a sheet switch, a resize. */
    jump(to: number, command = 'sheet.command.scroll-view') {
      emit(Event.BeforeCommandExecute, { id: command })
      at = to
      emit(Event.Scroll)
      emit(Event.CommandExecuted, { id: command })
    },
    touch(type: string, fingers: number) {
      const event = new globalThis.Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'touches', { value: Array.from({ length: fingers }) })
      element.dispatchEvent(event)
      return event
    },
  }
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function Reports({ grid }: { readonly grid: ReturnType<typeof fakeGrid> }) {
  const reporter = useFloatingReporter()
  useEffect(() => installFloatingReports(grid, reporter, grid.place), [grid, reporter])
  return null
}

function draw(
  grid: ReturnType<typeof fakeGrid>,
  mode: 'view' | 'edit' = 'view',
  below: ReactNode = null,
) {
  const noop = () => {}
  act(() =>
    root.render(
      <MobileLocaleProvider lang="en">
        <EditorShell
          docTitle="book.xlsx"
          docFormat="xlsx"
          saveState="saved"
          mode={mode}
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
          <Reports grid={grid} />
          {below}
        </EditorShell>
      </MobileLocaleProvider>,
    ),
  )
}
const row = () => host.querySelector('.ds-floating-row')!.getAttribute('data-visibility')
const on = (run: () => void) => act(run)

describe('the AI button and the sheet tabs', () => {
  const css = readFileSync(
    resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../src/renderer/editors/sheets/grid/grid.css',
    ),
    'utf8',
  )
  const rule = /([^{}/]+)\{\s*--m-floating-bottom:([^;]+);\s*\}/.exec(css)

  function drawTabs(
    count: number,
    mode: 'view' | 'edit' = 'view',
    formula = { open: false, toggle: () => {} },
  ) {
    const grid = fakeGrid()
    const sheets = Array.from({ length: count }, (_, i) => ({
      isSheetHidden: () => false,
      getSheetId: () => `s${i}`,
      getSheetName: () => `Sheet${i + 1}`,
    }))
    const api = grid.runtime.univerAPI as unknown as Record<string, unknown>
    api.getActiveWorkbook = () => ({ getSheets: () => sheets, getActiveSheet: () => sheets[0] })
    draw(
      grid,
      mode,
      <SheetSwitcher
        runtime={grid.runtime}
        mode={mode}
        lang="en"
        formulaOpen={formula.open}
        onToggleFormula={formula.toggle}
      />,
    )
    return grid
  }
  const lifted = () => host.querySelector('.ds-floating-row')!.matches(rule![1].trim())

  it('stands above them, clear of the safe area too', () => {
    expect(rule?.[2].replace(/\s+/g, ' ').trim()).toBe(
      'calc(max(var(--m-safe-bottom), var(--m-hit) + 1px) + var(--m-space-4))',
    )
    drawTabs(3)
    const button = host.querySelector('[data-testid="phone-view-ai-btn"]')!
    expect(button.closest('.ds-floating-row')).not.toBeNull()
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(3)
    expect(lifted()).toBe(true)
  })

  it('keeps its usual place while there are no tabs', () => {
    drawTabs(0)
    expect(host.querySelector('[data-testid="sheets-switcher"]')).toBeNull()
    expect(lifted()).toBe(false)
  })

  it('offers a labelled formula bar toggle in view mode', () => {
    const toggle = vi.fn()
    drawTabs(2, 'view', { open: true, toggle })
    const button = host.querySelector<HTMLButtonElement>('[data-testid="sheets-formula-toggle"]')!
    expect(button.title).toBe('Formula Bar')
    expect(button.getAttribute('aria-pressed')).toBe('true')
    act(() => button.click())
    expect(toggle).toHaveBeenCalledOnce()
  })

  it('comes back to the same place after it was hidden', () => {
    const grid = drawTabs(3)
    on(() => grid.push(400))
    expect(row()).toBe('hidden')
    expect(lifted()).toBe(true)
    on(() => grid.push(-400))
    expect(row()).toBe('shown')
    expect(lifted()).toBe(true)
  })

  it('floats neither in edit mode nor in a wide window', () => {
    drawTabs(3, 'edit')
    expect(host.querySelector('.ds-floating-tools')).toBeNull()
    act(() => root.render(null))
    window.innerWidth = 1280
    drawTabs(3)
    expect(host.querySelector('.ds-floating-tools')).toBeNull()
    expect(host.querySelector('[data-testid="tablet-ai-toggle"]')).not.toBeNull()
  })
})

describe('pushing the grid', () => {
  it('down hides the AI button, back up shows it', () => {
    const grid = fakeGrid()
    draw(grid)
    expect(host.querySelector('[data-testid="phone-view-ai-btn"]')).not.toBeNull()
    expect(row()).toBe('shown')
    on(() => grid.push(200))
    expect(row()).toBe('hidden')
    on(() => grid.push(-200))
    expect(row()).toBe('shown')
  })

  it('in small steps adds up', () => {
    const grid = fakeGrid()
    draw(grid)
    on(() => grid.push(20))
    expect(row()).toBe('shown')
    on(() => grid.push(20))
    on(() => grid.push(20))
    expect(row()).toBe('hidden')
  })

  it('to the last row shows it', () => {
    const grid = fakeGrid()
    draw(grid)
    on(() => grid.push(300))
    expect(row()).toBe('hidden')
    on(() => grid.push(20_000))
    expect(row()).toBe('shown')
  })

  it('sideways leaves it', () => {
    const grid = fakeGrid()
    draw(grid)
    for (let i = 0; i < 10; i += 1) on(() => grid.push(0))
    expect(row()).toBe('shown')
  })

  it('a sheet that fits the screen always shows it', () => {
    const grid = fakeGrid(0)
    draw(grid)
    on(() => grid.push(200))
    on(() => void grid.touch('touchstart', 2))
    expect(row()).toBe('shown')
  })

  it('in edit mode leaves it', () => {
    const grid = fakeGrid()
    draw(grid, 'edit')
    on(() => grid.push(400))
    expect(row()).toBe('shown')
  })
})

describe('moves that are not the reader pushing', () => {
  it('never hide it, and do not count for the next push', () => {
    const grid = fakeGrid()
    draw(grid)
    on(() => grid.jump(5000))
    expect(row()).toBe('shown')
    on(() => grid.push(10))
    expect(row()).toBe('shown')
  })

  it('keep it hidden until the reader comes back, unless they reach an end', () => {
    const grid = fakeGrid()
    draw(grid)
    on(() => grid.push(400))
    on(() => grid.jump(3000))
    expect(row()).toBe('hidden')
    on(() => grid.jump(0))
    expect(row()).toBe('shown')
  })

  it('another sheet starts shown', () => {
    const grid = fakeGrid()
    draw(grid)
    on(() => grid.push(400))
    expect(row()).toBe('hidden')
    on(() => grid.emit(grid.Event.ActiveSheetChanged))
    expect(row()).toBe('shown')
  })
})

describe('a find that goes to another sheet', () => {
  const openFind = () => {
    const find = document.createElement('div')
    find.setAttribute('role', 'dialog')
    document.body.appendChild(find)
    return find
  }
  const close = async (find: Element) => {
    await act(async () => find.remove())
  }

  it('leaves what is hidden alone, and starts the sheet shown once find has closed', async () => {
    const grid = fakeGrid()
    draw(grid)
    on(() => grid.push(400))
    const find = openFind()
    on(() => {
      grid.emit(grid.Event.ActiveSheetChanged)
      grid.jump(5000)
    })
    expect(row()).toBe('hidden')
    on(() => grid.emit(grid.Event.ActiveSheetChanged))
    expect(row()).toBe('hidden')
    await close(find)
    expect(row()).toBe('shown')
    on(() => grid.push(400))
    expect(row()).toBe('hidden')
  })

  it('leaves what is shown alone', async () => {
    const grid = fakeGrid()
    draw(grid)
    const find = openFind()
    on(() => {
      grid.emit(grid.Event.ActiveSheetChanged)
      grid.jump(5000)
    })
    expect(row()).toBe('shown')
    await close(find)
    expect(row()).toBe('shown')
  })

  it('waits for nothing after the grid has left', async () => {
    const grid = fakeGrid()
    const reporter = { scrolled: vi.fn(), zooming: vi.fn(), reset: vi.fn() }
    const stop = installFloatingReports(grid, reporter as never, grid.place)
    const find = openFind()
    grid.emit(grid.Event.ActiveSheetChanged)
    stop()
    reporter.reset.mockClear()
    await close(find)
    expect(reporter.reset).not.toHaveBeenCalled()
  })
})

describe('two fingers', () => {
  it('hide it while they zoom, without taking the touch from the grid', () => {
    const grid = fakeGrid()
    draw(grid)
    on(() => void grid.touch('touchstart', 1))
    expect(row()).toBe('shown')
    let start: globalThis.Event
    on(() => void (start = grid.touch('touchstart', 2)))
    expect(row()).toBe('hidden')
    expect(start!.defaultPrevented).toBe(false)
    on(() => void grid.touch('touchend', 1))
    expect(row()).toBe('hidden')
    on(() => void grid.touch('touchend', 0))
    expect(row()).toBe('shown')
  })
})

describe('leaving the grid', () => {
  it('lets every listener go and forgets what was hidden', () => {
    const grid = fakeGrid()
    const reporter = { scrolled: vi.fn(), zooming: vi.fn(), reset: vi.fn() }
    const stop = installFloatingReports(grid, reporter as never, grid.place)
    expect(grid.count()).toBe(5)
    reporter.reset.mockClear()
    stop()
    expect(grid.count()).toBe(0)
    expect(reporter.reset).toHaveBeenCalledTimes(1)
    reporter.scrolled.mockClear()
    grid.push(300)
    grid.touch('touchstart', 2)
    expect(reporter.scrolled).not.toHaveBeenCalled()
    expect(reporter.zooming).not.toHaveBeenCalled()
  })

  it('reports nothing while the sheet has no render unit', () => {
    const grid = fakeGrid()
    const reporter = { scrolled: vi.fn(), zooming: vi.fn(), reset: vi.fn() }
    installFloatingReports(grid, reporter as never, () => {
      throw new Error('no render unit')
    })
    expect(() => grid.push(300)).not.toThrow()
    expect(reporter.scrolled).not.toHaveBeenCalled()
  })
})

describe('where the grid is', () => {
  const viewport = (scrollY: number, limitY: number, frozen = 0, ratio = 10) =>
    ({
      viewportScrollY: scrollY,
      getScrollBar: () => ({ limitY }),
      transScroll2ViewportScrollValue: (_x: number, y: number) => ({ x: 0, y: y * ratio + frozen }),
    }) as unknown as Viewport

  it('is counted in screen pixels from the first row under the frozen ones', () => {
    expect(viewportPlace(viewport(60, 100, 60), 1)).toEqual({ fromStart: 0, fromEnd: 1000 })
    expect(viewportPlace(viewport(160, 100, 60), 2)).toEqual({ fromStart: 200, fromEnd: 1800 })
  })

  it('never leaves the range, and is unknown without a scroll bar', () => {
    expect(viewportPlace(viewport(1010, 100), 1)).toEqual({ fromStart: 1000, fromEnd: 0 })
    expect(viewportPlace(viewport(5, 0), 1)).toEqual({ fromStart: 0, fromEnd: 0 })
    const bare = { ...viewport(5, 0), getScrollBar: () => null } as unknown as Viewport
    expect(viewportPlace(bare, 1)).toBeNull()
  })

  it("the reader's command is the one Univer sends for a finger and its glide", () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const source = readFileSync(
      resolve(here, '../../../node_modules/@univerjs/sheets-ui/lib/es/index.js'),
      'utf8',
    )
    expect(source).toContain(`const SetScrollRelativeCommand = {\n\tid: "${READER_SCROLL_COMMAND}"`)
    const touch = source.slice(source.indexOf('class MobileSheetsScrollRenderController'))
    expect(touch.slice(0, 40_000).split('SetScrollRelativeCommand.id').length - 1).toBe(2)
  })
})
