import { describe, expect, it, vi } from 'vitest'
import { InMemoryWorkbookAdapter } from '@genoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookOperation } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import type { CellState } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { settleBatchReads } from '../src/renderer/batch-reads'
import { proposeOperations, type PlanContext } from '../src/renderer/plan-operations'

const CELLS: Record<string, CellState> = {
  A1: { value: 'Kim' },
  B1: { value: 65 },
  A2: { value: 'Lee' },
  B2: { value: 83 },
  A3: { value: 'Park' },
  B3: { value: 70 },
}
const read = (address: string): CellState => CELLS[address] ?? { value: null }
const sort: WorkbookOperation = {
  op: 'sort_range',
  sheetId: 's',
  range: 'A1:B3',
  byColumn: 'B',
  order: 'desc',
}
const set = (address: string, value: string | number): WorkbookOperation => ({
  op: 'set_cell',
  sheetId: 's',
  address,
  value,
})

/** what the cells hold once the batch is done, the last write winning */
function after(operations: readonly WorkbookOperation[]): Record<string, unknown> {
  const out = Object.fromEntries(Object.entries(CELLS).map(([at, cell]) => [at, cell.value]))
  for (const op of operations) if (op.op === 'set_cell') out[op.address] = op.value
  return out
}

describe('settleBatchReads', () => {
  it('sorts with the score the same batch wrote first', () => {
    expect(after(settleBatchReads([set('B1', 100), sort], read))).toEqual({
      A1: 'Kim',
      B1: 100,
      A2: 'Lee',
      B2: 83,
      A3: 'Park',
      B3: 70,
    })
    expect(after(settleBatchReads([set('A3', 'Choi'), set('B3', 90), sort], read))).toEqual({
      A1: 'Choi',
      B1: 90,
      A2: 'Lee',
      B2: 83,
      A3: 'Kim',
      B3: 65,
    })
  })

  it('works out a second replace from what the first one wrote', () => {
    const replace = (find: string, next: string): WorkbookOperation => ({
      op: 'find_replace',
      sheetId: 's',
      range: 'A1:A3',
      find,
      replace: next,
    })
    const settled = settleBatchReads([set('A1', 'old name'), replace('old', 'new')], read)
    expect(after(settled).A1).toBe('new name')
    const twice = settleBatchReads([replace('Ki', 'Ka'), replace('am', 'ang')], read)
    expect(after(twice).A1).toBe('Kang')
  })

  it('leaves a batch alone when nothing it reads was written before', () => {
    for (const batch of [
      [sort],
      [sort, set('B1', 1)],
      [set('D9', 1), sort],
      [{ ...set('B1', 1), sheetId: 'other' }, sort],
      [{ op: 'format_range', sheetId: 's', range: 'A1:B1', format: { bold: true } }, sort],
    ] as WorkbookOperation[][]) {
      expect(settleBatchReads(batch, read)).toEqual(batch)
    }
  })

  it('refuses what only the apply step could know', () => {
    const fill: WorkbookOperation = {
      op: 'fill_range',
      sheetId: 's',
      source: 'B1',
      target: 'B1:B3',
    }
    expect(() => settleBatchReads([fill, sort], read)).toThrow('separate batch')
    const wide = { ...sort, range: 'A1:B3000' } as WorkbookOperation
    expect(() => settleBatchReads([set('B1', 1), wide], read)).toThrow('separate batch')
    expect(settleBatchReads([fill, wide], read)).toEqual([fill, wide])
  })
})

describe('what runs before the single-cell writes of its batch', () => {
  // B4 is worked out from B1:B3
  const withAverage = (address: string): CellState =>
    address === 'B4' ? { value: 72.7, formula: '=AVERAGE(B1:B3)' } : read(address)
  const op = (fields: Record<string, unknown>) =>
    ({ sheetId: 's', ...fields }) as unknown as WorkbookOperation
  const refused: Array<[string, WorkbookOperation[]]> = [
    ['an average frozen', [op({ op: 'convert_to_values', range: 'B4' })]],
    ['the written cell copied', [op({ op: 'copy_range', source: 'A1:B1', target: 'D1' })]],
    ['the written cell moved', [op({ op: 'move_range', source: 'A1:B1', target: 'D1' })]],
    ['a copy over the written cell', [op({ op: 'copy_range', source: 'B2', target: 'B1' })]],
    [
      'rows with a formula picked by a filter',
      [
        op({
          op: 'copy_range',
          source: 'A2:B4',
          target: 'D1',
          filterColumn: 'A',
          filterValues: ['Lee'],
        }),
      ],
    ],
    [
      'a pivot over the written cell',
      [op({ op: 'add_pivot', sourceRange: 'A1:B3', targetCell: 'D1', rowFields: ['Kim'] })],
    ],
    ['a pivot worked out again', [op({ op: 'refresh_pivot' })]],
    ['a filter by value', [op({ op: 'set_filter_criteria', column: 'B', values: ['100'] })]],
    ['a fill over the written cell', [op({ op: 'fill_range', source: 'A1', target: 'A1:B3' })]],
    ['a large clear over the written cell', [op({ op: 'clear_range', range: 'A1:B3000' })]],
  ]
  it.each(refused)('%s is refused after a write, and fine without one', (_name, later) => {
    expect(() => settleBatchReads([set('B1', 100), ...later], withAverage)).toThrow(
      'separate batch',
    )
    expect(settleBatchReads(later, withAverage)).toEqual(later)
    // in the other order the write comes last, as it was asked for
    const first = [...later, set('B1', 100)]
    expect(settleBatchReads(first, withAverage)).toEqual(first)
  })

  it('lets through what does not depend on the write', () => {
    for (const later of [
      op({ op: 'copy_range', source: 'A2:B3', target: 'D1' }),
      op({ op: 'copy_range', source: 'A4:B4', target: 'D1' }),
      // a fill reads its source as the batch wrote it
      op({ op: 'fill_range', source: 'B1', target: 'B1:B3' }),
      op({ op: 'set_filter_criteria', column: 'B', values: null }),
      op({ op: 'add_pivot', sourceRange: 'A2:B3', targetCell: 'D1', rowFields: ['Lee'] }),
      op({ op: 'add_chart', dataRange: 'A1:B3' }),
    ]) {
      const batch = [set('B1', 100), later]
      expect(settleBatchReads(batch, withAverage)).toEqual(batch)
    }
  })
})

describe('proposeOperations with a write and a sort in one batch', () => {
  const context = (cells: Record<string, CellState> = CELLS) => {
    const adapter = new InMemoryWorkbookAdapter({
      revision: 0,
      sheets: [{ id: 's', name: 'Sheet1', cells }],
    })
    return {
      adapterRef: { current: adapter },
      univerRef: { current: null },
      lazyWorkbookRef: { current: null },
      lazyPreviewRef: { current: null },
      setPreview: vi.fn(),
      autoApplySafePlan: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as PlanContext
  }

  it('plans the new score into its sorted row', () => {
    const outcome = proposeOperations(context(), [set('B3', 90), sort], 'fix and sort')
    if (!outcome.ok) throw new Error(outcome.error)
    const last = new Map(outcome.plan.cellChanges.map((c) => [c.address, c.after.value]))
    expect([last.get('A1'), last.get('B1')]).toEqual(['Park', 90])
    expect([last.get('A3'), last.get('B3')]).toEqual(['Kim', 65])
  })

  it('asks for two batches to fix a score and freeze the average', () => {
    const cells = { ...CELLS, B4: { value: null, formula: '=AVERAGE(B1:B3)' } }
    const ctx = context(cells)
    const freeze: WorkbookOperation = { op: 'convert_to_values', sheetId: 's', range: 'B4' }
    const outcome = proposeOperations(ctx, [set('B1', 100), freeze], 'fix and freeze')
    expect(outcome).toMatchObject({ ok: false })
    expect((outcome as { error: string }).error).toContain('nothing was applied')
    expect(ctx.autoApplySafePlan).not.toHaveBeenCalled()
  })

  it.each(['insert_rows', 'delete_rows'] as const)('refuses %s beside a cell write', (op) => {
    const ctx = context()
    const rows: WorkbookOperation = { op, sheetId: 's', row: 2, count: 1 }
    for (const batch of [
      [rows, set('B3', 1)],
      [set('B3', 1), rows],
    ]) {
      expect(proposeOperations(ctx, batch, 'rows and cells')).toMatchObject({ ok: false })
    }
    expect(ctx.autoApplySafePlan).not.toHaveBeenCalled()
  })
})
