// Continuous fill from the edit-mode cell menu (spec B5): the source runs from the
// selection's first line to its last line with a value or formula, the fill area is
// the empty lines after it, and the fill is Univer's drag auto-fill of that source
// over the whole selection (1, 2 -> 3, 4). Never overwrites, asks for the full load
// first on a streamed workbook, honours protection, and undoes in one step.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ICellData, IRange } from '@univerjs/core'
import { IAutoFillService } from '@univerjs/sheets'
import { t } from '../../sheets/src/renderer/i18n/locale'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import {
  CONTINUOUS_FILL_COMMAND,
  isEmptyFillCell,
  planContinuousFill,
  runCellMenuAction,
} from '../src/renderer/editors/sheets/grid/cellMenu'
import { CellMenuSheet } from '../src/renderer/editors/sheets/grid/CellMenuSheet'
import { closeGrids, openGrid } from './helpers/sheetsPhoneGrid'

const TIMEOUT = 120_000

const mounts: Array<{ div: HTMLElement; root: Root }> = []
afterEach(async () => {
  await act(async () => {
    for (const { div, root } of mounts.splice(0)) {
      root.unmount()
      div.remove()
    }
  })
  closeGrids()
})

const range = (startRow: number, startColumn: number, endRow: number, endColumn: number) =>
  ({ startRow, startColumn, endRow, endColumn }) satisfies IRange

/** A sparse grid of cells keyed by `row,column`. */
function cells(entries: Record<string, ICellData>) {
  return (row: number, column: number): ICellData | undefined => entries[`${row},${column}`]
}

describe('continuous fill plan', () => {
  it('treats a cell as empty only without a value and without a formula', () => {
    expect(isEmptyFillCell(undefined)).toBe(true)
    expect(isEmptyFillCell(null)).toBe(true)
    expect(isEmptyFillCell({})).toBe(true)
    expect(isEmptyFillCell({ s: 'bold' })).toBe(true)
    expect(isEmptyFillCell({ v: '' })).toBe(true)
    expect(isEmptyFillCell({ v: 0 })).toBe(false)
    expect(isEmptyFillCell({ v: 'a' })).toBe(false)
    expect(isEmptyFillCell({ f: '=A1+1' })).toBe(false)
    expect(isEmptyFillCell({ si: 'shared-1' })).toBe(false)
    expect(
      isEmptyFillCell({ p: { id: 'd', documentStyle: {}, body: { dataStream: 'hi\r\n' } } }),
    ).toBe(false)
    expect(
      isEmptyFillCell({ p: { id: 'd', documentStyle: {}, body: { dataStream: '\r\n' } } }),
    ).toBe(true)
  })

  it('takes the source down to the last line with a value and fills the empty lines after it', () => {
    const plan = planContinuousFill(
      [range(0, 0, 5, 0)],
      'down',
      cells({ '0,0': { v: 1 }, '1,0': { v: 2 } }),
    )
    expect(plan).toEqual({
      kind: 'fill',
      source: range(0, 0, 1, 0),
      target: range(0, 0, 5, 0),
    })
  })

  it('keeps a blank line inside the source', () => {
    const plan = planContinuousFill(
      [range(0, 0, 6, 0)],
      'down',
      cells({ '0,0': { v: 1 }, '2,0': { v: 3 } }),
    )
    expect(plan).toEqual({
      kind: 'fill',
      source: range(0, 0, 2, 0),
      target: range(0, 0, 6, 0),
    })
  })

  it('counts any selected column, and treats a format-only cell as empty', () => {
    const plan = planContinuousFill(
      [range(0, 0, 5, 1)],
      'down',
      cells({
        '0,0': { v: 1 },
        '2,1': { f: '=A1*2' },
        '4,0': { s: 'fill-yellow' },
        '5,1': { s: 'bold' },
      }),
    )
    expect(plan).toEqual({
      kind: 'fill',
      source: range(0, 0, 2, 1),
      target: range(0, 0, 5, 1),
    })
  })

  it('mirrors the rule for the right direction', () => {
    const plan = planContinuousFill(
      [range(2, 1, 3, 6)],
      'right',
      cells({ '2,1': { v: 1 }, '2,2': { v: 2 }, '3,3': { v: 'x' }, '3,5': { s: 'bold' } }),
    )
    expect(plan).toEqual({
      kind: 'fill',
      source: range(2, 1, 3, 3),
      target: range(2, 1, 3, 6),
    })
  })

  it('refuses several ranges, an all-empty selection, and a selection without an empty line after the values', () => {
    const one = cells({ '0,0': { v: 1 }, '3,0': { v: 4 } })
    expect(planContinuousFill([range(0, 0, 3, 0), range(5, 0, 6, 0)], 'down', one)).toEqual({
      kind: 'refused',
      reason: 'multipleRanges',
    })
    expect(planContinuousFill([range(0, 2, 5, 3)], 'down', one)).toEqual({
      kind: 'refused',
      reason: 'noValues',
    })
    expect(planContinuousFill([range(0, 0, 0, 0)], 'down', cells({}))).toEqual({
      kind: 'refused',
      reason: 'noValues',
    })
    // The last selected line has a value.
    expect(planContinuousFill([range(0, 0, 3, 0)], 'down', one)).toEqual({
      kind: 'refused',
      reason: 'noEmptyCells',
    })
    // A one-line selection has nowhere to fill downwards.
    expect(planContinuousFill([range(0, 0, 0, 3)], 'down', one)).toEqual({
      kind: 'refused',
      reason: 'noEmptyCells',
    })
    // ...and a one-column selection nowhere to fill to the right.
    expect(planContinuousFill([range(0, 0, 3, 0)], 'right', one)).toEqual({
      kind: 'refused',
      reason: 'noEmptyCells',
    })
    expect(planContinuousFill([], 'down', one)).toEqual({ kind: 'refused', reason: 'noValues' })
  })
})

describe('continuous fill on the phone grid', () => {
  it(
    'fills 1, 2 down to 3, 4 like a drag, records the edits, and one undo takes it all back',
    async () => {
      const app = await openGrid()
      app.sheet.getRange('A1:A2').setValues([[1], [2]])
      app.select('A1:A4')
      const messages: string[] = []
      const fills: unknown[] = []
      const sub = app.grid.runtime.univerAPI.addEvent(
        app.grid.runtime.univerAPI.Event.CommandExecuted,
        (event) => {
          if (event.id === CONTINUOUS_FILL_COMMAND) fills.push(event.params)
        },
      )
      expect(
        await runCellMenuAction(app.grid, 'fillDown', {
          lang: 'en',
          onMessage: (m) => messages.push(m),
        }),
      ).toBe(true)
      sub.dispose()
      expect(messages).toEqual([])
      expect([0, 1, 2, 3].map((row) => app.value(row, 0))).toEqual([1, 2, 3, 4])
      expect(fills).toHaveLength(1)
      const params = fills[0] as Record<string, unknown>
      expect(params.sourceRange).toMatchObject(range(0, 0, 1, 0))
      expect(params.targetRange).toMatchObject(range(0, 0, 3, 0))
      expect(params).not.toHaveProperty('applyType')
      expect(
        app
          .edits()
          .filter((edit) => edit.row >= 2)
          .map(({ row, column, value }) => [row, column, value]),
      ).toEqual([
        [2, 0, 3],
        [3, 0, 4],
      ])

      await app.grid.runtime.univerAPI.undo()
      expect([0, 1, 2, 3].map((row) => app.value(row, 0))).toEqual([1, 2, undefined, undefined])
    },
    TIMEOUT,
  )

  it(
    "does not leave Univer's desktop fill-options button up afterwards",
    async () => {
      const app = await openGrid()
      app.sheet.getRange('A1:A2').setValues([[1], [2]])
      app.select('A1:A4')
      const autoFill = app.grid.runtime.univer.__getInjector().get(IAutoFillService)
      const shown: boolean[] = []
      const sub = autoFill.showMenu$.subscribe((show) => shown.push(show))
      expect(await runCellMenuAction(app.grid, 'fillDown', { lang: 'en' })).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 0))
      sub.unsubscribe()
      // Univer raised it inside the fill; the phone puts it straight back down.
      expect(shown).toContain(true)
      expect(shown.at(-1)).toBe(false)
      expect([0, 1, 2, 3].map((row) => app.value(row, 0))).toEqual([1, 2, 3, 4])
    },
    TIMEOUT,
  )

  it(
    'fills to the right the same way',
    async () => {
      const app = await openGrid()
      // Row 6: the helper puts a value in D1.
      app.sheet.getRange('A6:B6').setValues([[1, 2]])
      app.select('A6:D6')
      expect(await runCellMenuAction(app.grid, 'fillRight', { lang: 'en' })).toBe(true)
      expect([0, 1, 2, 3].map((column) => app.value(5, column))).toEqual([1, 2, 3, 4])
    },
    TIMEOUT,
  )

  it(
    'says why and changes nothing when it cannot fill',
    async () => {
      const app = await openGrid()
      app.sheet.getRange('A1:A2').setValues([[1], [2]])
      const run = async (a1: string | string[], action: 'fillDown' | 'fillRight') => {
        if (Array.isArray(a1)) {
          app.workbook.setActiveRange(app.sheet.getRange(a1[0]!))
          const injector = app.injector
          const { SheetsSelectionsService } = await import('@univerjs/sheets')
          const selections = injector.get(SheetsSelectionsService)
          const toSelection = (r: IRange) => ({
            range: { ...r, rangeType: 0 },
            primary: null,
            style: null,
          })
          selections.setSelections(app.workbook.getId(), 'sheet-1', [
            toSelection(range(0, 0, 3, 0)),
            toSelection(range(0, 2, 3, 2)),
          ])
        } else {
          app.select(a1)
        }
        const messages: string[] = []
        const ok = await runCellMenuAction(app.grid, action, {
          lang: 'en',
          onMessage: (m) => messages.push(m),
        })
        return { ok, messages }
      }
      const before = app.edits().length
      expect(await run(['A1:A4', 'C1:C4'], 'fillDown')).toEqual({
        ok: false,
        messages: [translateMobile('en', 'sheetsFillMultipleRanges')],
      })
      expect(await run('C1:C4', 'fillDown')).toEqual({
        ok: false,
        messages: [translateMobile('en', 'sheetsFillNoValues')],
      })
      expect(await run('A1:A2', 'fillDown')).toEqual({
        ok: false,
        messages: [translateMobile('en', 'sheetsFillNoEmptyCells')],
      })
      expect(await run('A1:A4', 'fillRight')).toEqual({
        ok: false,
        messages: [translateMobile('en', 'sheetsFillNoEmptyCells')],
      })
      expect(app.edits().length).toBe(before)
    },
    TIMEOUT,
  )

  it(
    'asks for the full load before reading an unloaded selection, and does not fill',
    async () => {
      const app = await openGrid()
      app.sheet.getRange('A1:A2').setValues([[1], [2]])
      app.state.flags.preloadComplete = false
      ;(app.state as { formulaMode: boolean }).formulaMode = false
      app.state.loadedRanges.set('sheet-1', {
        startRow: 0,
        endRow: 2,
        startColumn: 0,
        endColumn: 7,
      })
      app.select('A1:A6')
      const prompts: string[] = []
      const messages: string[] = []
      expect(
        await runCellMenuAction(app.grid, 'fillDown', {
          lang: 'en',
          onFullLoadPrompt: (p) => prompts.push(p),
          onMessage: (m) => messages.push(m),
        }),
      ).toBe(false)
      expect(prompts).toEqual(['ask'])
      expect(messages).toEqual([])
      expect([2, 3, 4, 5].map((row) => app.value(row, 0))).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ])

      // Inside the loaded window it fills without asking.
      app.select('A1:A3')
      expect(
        await runCellMenuAction(app.grid, 'fillDown', {
          lang: 'en',
          onFullLoadPrompt: (p) => prompts.push(p),
        }),
      ).toBe(true)
      expect(prompts).toEqual(['ask'])
      expect(app.value(2, 0)).toBe(3)
    },
    TIMEOUT,
  )

  it(
    'is refused on a protected sheet with the usual notice and no partial change',
    async () => {
      const app = await openGrid({ protect: true })
      const matrix = app.sheet.getSheet().getCellMatrix()
      matrix.setValue(0, 0, { v: 1 })
      matrix.setValue(1, 0, { v: 2 })
      app.select('A1:A4')
      app.notices.length = 0
      expect(await runCellMenuAction(app.grid, 'fillDown', { lang: 'en' })).toBe(false)
      expect(app.notices).toEqual([t('appProtectedCellBlocked')])
      expect([2, 3].map((row) => app.value(row, 0))).toEqual([undefined, undefined])
      expect(app.edits()).toEqual([])
    },
    TIMEOUT,
  )
})

describe('continuous fill in the cell menu', () => {
  function mount(props: Parameters<typeof CellMenuSheet>[0]): HTMLElement {
    const div = document.createElement('div')
    document.body.appendChild(div)
    const root = createRoot(div)
    mounts.push({ div, root })
    act(() => {
      root.render(
        <MobileLocaleProvider lang="en">
          <CellMenuSheet {...props} />
        </MobileLocaleProvider>,
      )
    })
    return div
  }

  it(
    'follows the selection while open: a long press that collapsed it and then put it back',
    async () => {
      const app = await openGrid()
      app.sheet.getRange('A1:A2').setValues([[1], [2]])
      // what the menu sees first on a phone: Univer selected the pressed cell
      app.select('A3')
      const el = mount({
        open: true,
        grid: app.grid,
        mode: 'edit',
        lang: 'en',
        onClose: () => undefined,
      })
      const down = () =>
        el.querySelector<HTMLButtonElement>('[data-testid="sheets-cell-fillDown"]')!
      expect(down().getAttribute('aria-disabled')).toBe('true')
      // the gesture layer puts the range back
      await act(async () => {
        app.select('A1:A4')
      })
      await vi.waitFor(() => expect(down().getAttribute('aria-disabled')).toBeNull())
      expect(el.textContent).toContain('A1:A4')
    },
    TIMEOUT,
  )

  it(
    'shows the two entries only in edit mode, dims a refused one, and toasts its reason when pressed',
    async () => {
      const app = await openGrid()
      app.sheet.getRange('A1:A2').setValues([[1], [2]])
      app.select('A1:A4')

      const viewEl = mount({
        open: true,
        grid: app.grid,
        mode: 'view',
        lang: 'en',
        onClose: () => undefined,
      })
      expect(viewEl.querySelector('[data-testid="sheets-cell-fillDown"]')).toBeNull()
      expect(viewEl.querySelector('[data-testid="sheets-cell-fillRight"]')).toBeNull()

      const onClose = vi.fn()
      const messages: string[] = []
      const editEl = mount({
        open: true,
        grid: app.grid,
        mode: 'edit',
        lang: 'en',
        onClose,
        onMessage: (m) => messages.push(m),
      })
      const down = editEl.querySelector<HTMLButtonElement>('[data-testid="sheets-cell-fillDown"]')!
      const right = editEl.querySelector<HTMLButtonElement>(
        '[data-testid="sheets-cell-fillRight"]',
      )!
      expect(down.textContent).toContain(translateMobile('en', 'sheetsFillDown'))
      expect(right.textContent).toContain(translateMobile('en', 'sheetsFillRight'))
      // Down can fill; right has no empty column to fill, so it looks dimmed yet stays pressable.
      expect(down.disabled).toBe(false)
      expect(down.getAttribute('aria-disabled')).toBeNull()
      expect(right.disabled).toBe(false)
      expect(right.getAttribute('aria-disabled')).toBe('true')

      await act(async () => {
        right.click()
      })
      await vi.waitFor(() =>
        expect(messages).toEqual([translateMobile('en', 'sheetsFillNoEmptyCells')]),
      )
      expect(app.value(0, 1)).toBeUndefined()

      await act(async () => {
        down.click()
      })
      await vi.waitFor(() => expect(app.value(3, 0)).toBe(4))
      expect(onClose).toHaveBeenCalled()
    },
    TIMEOUT,
  )
})
