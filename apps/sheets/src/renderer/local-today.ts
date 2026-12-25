import {
  BaseFunction,
  excelDateSerial,
  FUNCTION_NAMES_DATE,
  NumberValueObject,
} from '@univerjs/engine-formula'

import type { UniverRuntime, UniverWorksheet } from './univer-state'

function localTodaySerial(): number {
  const now = new Date()
  return excelDateSerial(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())))
}

class LocalToday extends BaseFunction {
  override minParams = 0
  override maxParams = 0

  override calculate() {
    return NumberValueObject.create(localTodaySerial(), 'yyyy/mm/dd;@')
  }
}

// Univer 0.25.1 reads UTC in TODAY, although NOW and Excel use the local clock.
export const localTodayFunction: [typeof LocalToday, FUNCTION_NAMES_DATE.TODAY] = [
  LocalToday,
  FUNCTION_NAMES_DATE.TODAY,
]

const BARE_TODAY = /^=\s*TODAY\s*\(\s*\)\s*$/i
const OPENING_TODAY_WAIT_MS = 750

export async function waitForOpeningToday(
  formula: ReturnType<UniverRuntime['univerAPI']['getFormula']>,
  worksheet: UniverWorksheet,
  pendingCells?: Promise<void>,
): Promise<void> {
  const serial = localTodaySerial()
  const hasStaleToday = (): boolean => {
    let stale = false
    worksheet
      .getSheet()
      .getCellMatrix()
      .forValue((_row, _column, cell) => {
        stale = Boolean(cell?.f && BARE_TODAY.test(cell.f) && cell.v !== serial)
        return !stale
      })
    return stale
  }
  if (!pendingCells && !hasStaleToday()) return

  // Wait for the normal open-time pass, including the cells that depend on TODAY.
  await new Promise<void>((resolve) => {
    let rangesReady = pendingCells === undefined
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      subscription.dispose()
      resolve()
    }
    const finishIfFresh = () => {
      if (!finished && rangesReady && !hasStaleToday()) finish()
    }
    const timer = setTimeout(finish, OPENING_TODAY_WAIT_MS)
    const subscription = formula.calculationResultApplied(finishIfFresh)
    void pendingCells?.then(() => {
      rangesReady = true
      finishIfFresh()
    }, finish)
  })
}
