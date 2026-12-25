import { CellModeEnum, IUniverInstanceService } from '@univerjs/core'
import { ISheetClipboardService } from '@univerjs/preset-sheets-core'
import { describe, expect, it, vi } from 'vitest'
import { installTsvClipboardFix } from '../src/renderer/clipboard-tsv'
import type { UniverRuntime } from '../src/renderer/univer-state'

describe('large discrete clipboard bounds', () => {
  it.each([false, true])(
    'copies 200k rows without argument spread (descending=%s)',
    (descending) => {
      const rows = Array.from({ length: 200_000 }, (_, i) => (descending ? 199_999 - i : i))
      const matrix = {
        getValue: (row: number, column: number) =>
          row === 0 && column === 2 ? { v: 'edge' } : null,
      }
      const prototype = {
        getMatrixWithMergedCells: vi.fn(
          (_r: number, _c: number, _er: number, _ec: number, _mode: CellModeEnum) => matrix,
        ),
      }
      const worksheet = Object.create(prototype) as typeof prototype
      const service = {
        generateCopyContent: (_wb: string, _sheet: string, _range: unknown) => {
          worksheet.getMatrixWithMergedCells(0, 0, 199_999, 2, CellModeEnum.Both)
          return { plain: 'original', discreteRange: { rows, cols: [2, 0] } }
        },
      }
      const instances = { getUniverSheetInstance: () => ({ getSheetBySheetId: () => worksheet }) }
      const runtime = {
        univer: {
          __getInjector: () => ({
            get: (id: unknown) => {
              if (id === IUniverInstanceService) return instances
              if (id === ISheetClipboardService) return service
              throw new Error('Unexpected service')
            },
          }),
        },
      } as unknown as UniverRuntime
      const installed = installTsvClipboardFix(runtime)
      try {
        const result = service.generateCopyContent('wb', 's1', {})
        expect(result.plain.split('\n')).toHaveLength(200_000)
        expect(
          descending ? result.plain.endsWith('edge\t') : result.plain.startsWith('edge\t\n'),
        ).toBe(true)
        expect(worksheet.getMatrixWithMergedCells).toHaveBeenCalledTimes(1)
      } finally {
        installed.dispose()
      }
    },
  )
})
