// The spreadsheet's own sheets on the shared parts: every row of the line menu has an icon and
// runs its command, the freeze menu says which choice is on, the save questions answer once,
// and a choice that is off says why and cannot be picked.
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UniverRuntime } from '../../sheets/src/renderer/univer-state'
import { runHeaderAction } from '../src/renderer/editors/sheets/grid/headerMenu'
import { HeaderMenuSheet } from '../src/renderer/editors/sheets/grid/HeaderMenuSheet'
import { ViewMenuSheet } from '../src/renderer/editors/sheets/grid/ViewMenuSheet'
import { askSheetsChoice } from '../src/renderer/editors/sheets/save/choiceSheet'

vi.mock('../src/renderer/editors/sheets/grid/headerMenu', async (original) => ({
  ...(await original<object>()),
  currentAxisSpan: (_runtime: unknown, axis: string) => ({ axis, start: 2, end: 2, count: 1 }),
  currentLineSize: () => 24,
  runHeaderAction: vi.fn(async () => true),
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

function render(node: ReactNode) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(node))
}
const byId = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!

describe('the line menu', () => {
  it.each(['row', 'column'] as const)('of a %s has an icon on every row', (axis) => {
    const onClose = vi.fn()
    render(
      <HeaderMenuSheet runtime={{} as UniverRuntime} axis={axis} lang="en" onClose={onClose} />,
    )
    const rows = [...byId('sheets-header-actions').querySelectorAll('button')]
    expect(rows).toHaveLength(5)
    for (const row of rows) expect(row.querySelector('svg')).not.toBeNull()
    expect(rows.at(-1)!.classList.contains('ds-action-danger')).toBe(true)
    act(() => byId('ds-action-sheets-header-insertBefore').click())
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(runHeaderAction).toHaveBeenLastCalledWith(
      expect.anything(),
      axis,
      'insertBefore',
      undefined,
    )
  })

  it('sets the line size from its field', () => {
    render(<HeaderMenuSheet runtime={{} as UniverRuntime} axis="row" lang="en" onClose={vi.fn()} />)
    expect(byId('sheets-header-size').type).toBe('submit')
    act(() => byId('sheets-header-size').click())
    expect(runHeaderAction).toHaveBeenLastCalledWith(expect.anything(), 'row', 'size', 24)
  })
})

describe('the freeze menu', () => {
  it('marks the choice that is on', () => {
    const sheet = { getFrozenRows: () => 1, getFrozenColumns: () => 0, cancelFreeze: vi.fn() }
    const runtime = {
      univerAPI: { getActiveWorkbook: () => ({ getActiveSheet: () => sheet }) },
    } as unknown as UniverRuntime
    render(<ViewMenuSheet open runtime={runtime} lang="en" onClose={vi.fn()} />)
    const pressed = (id: string) => byId(`sheets-view-freeze-${id}`).getAttribute('aria-pressed')
    expect([pressed('row'), pressed('column'), pressed('none')]).toEqual(['true', 'false', 'false'])
    act(() => byId('sheets-view-freeze-none').click())
    expect(sheet.cancelFreeze).toHaveBeenCalledTimes(1)
  })
})

describe('the save questions', () => {
  const ask = () =>
    askSheetsChoice({
      title: 'Save as',
      choices: [
        { id: 'workbook', label: 'Workbook' },
        { id: 'ods', label: 'ODS', detail: 'Locked with a password', disabled: true },
      ],
      cancelLabel: 'Cancel',
      testId: 'sheets-format-sheet',
    })
  const open = () => {
    let result!: Promise<string | null>
    act(() => {
      result = ask()
    })
    return result
  }
  const gone = () => act(() => new Promise<void>((done) => setTimeout(done, 5)))

  it.each([
    ['sheets-choice-workbook', 'workbook'],
    ['sheets-choice-cancel', null],
  ])('%s answers %s and closes', async (id, expected) => {
    const result = open()
    act(() => byId(id).click())
    expect(await result).toBe(expected)
    await gone()
    expect(byId('sheets-format-sheet')).toBeNull()
  })

  it('say why a choice is off', async () => {
    const result = open()
    expect(byId('sheets-choice-ods').disabled).toBe(true)
    expect(byId('sheets-choice-ods').textContent).toContain('Locked with a password')
    act(() => byId('sheets-choice-cancel').click())
    expect(await result).toBeNull()
    await gone()
  })
})
