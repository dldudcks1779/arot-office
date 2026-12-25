import { CellValueType } from '@univerjs/core'
import { describe, expect, it, vi } from 'vitest'
import { solveGoalSeek } from '../src/renderer/goal-seek'
import type { UniverRuntime } from '../src/renderer/univer-state'

vi.mock('../src/renderer/calc-options', () => ({
  isManualCalculation: () => false,
  calculateNow: vi.fn(),
}))
vi.mock('../src/renderer/i18n/locale', () => ({ t: (key: string) => key }))

function fixture(initial: number) {
  let value = initial
  let onEnd: (() => void) | undefined
  const changing = {
    getValue: () => value,
    getCellData: () => ({ v: value, t: CellValueType.NUMBER }),
    getFormula: () => '',
    setValue: vi.fn((next: number) => {
      value = next
      queueMicrotask(() => onEnd?.())
    }),
  }
  const target = { getValue: () => value, getFormula: () => '=A1' }
  const runtime = {
    univerAPI: {
      getActiveWorkbook: () => ({
        getActiveSheet: () => ({
          getRange: (_row: number, column: number) => (column === 0 ? changing : target),
        }),
      }),
      getFormula: () => ({
        calculationEnd: (callback: () => void) => {
          onEnd = callback
          return {
            dispose: () => {
              onEnd = undefined
            },
          }
        },
      }),
    },
  } as unknown as UniverRuntime
  return { runtime, changing }
}

describe('Goal Seek initial probe stays finite', () => {
  it.each([Number.MAX_VALUE, Number.MAX_VALUE * 0.999])(
    'can probe down from a finite seed %s',
    async (initial) => {
      const { runtime, changing } = fixture(initial)
      const wanted = initial - Math.abs(initial) * 0.01
      expect(
        await solveGoalSeek(runtime, { setCell: 'B1', byCell: 'A1', toValue: wanted }),
      ).toMatchObject({ found: true, solution: wanted })
      expect(changing.setValue.mock.calls.every(([value]) => Number.isFinite(value))).toBe(true)
    },
  )
  it.each([10, -10])('retains normal convergence from %s', async (initial) => {
    const { runtime } = fixture(initial)
    expect(await solveGoalSeek(runtime, { setCell: 'B1', byCell: 'A1', toValue: 8 })).toMatchObject(
      { found: true, solution: 8 },
    )
  })
})
