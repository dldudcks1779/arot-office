// A conditional format the workbook already carries must paint on the phone's grid: the fill of a
// cellIs rule and the colour a colour scale gives a cell. The phone boots Univer's *mobile*
// conditional-format UI plugin, whose controllers are only registered (never built) — this is where
// that shows. The data bar and icon set cases do not draw on either grid in Univer 0.25.1 (no
// package renders them); they are here so the phone hands the renderer the same thing the desktop
// does, and so a later Univer that does draw them draws them on both.
import { InterceptorEffectEnum } from '@univerjs/core'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import {
  AddCfCommand,
  CFNumberOperator,
  CFRuleType,
  CFSubRuleType,
  CFValueType,
  IIconSetType,
  type IConditionFormattingRule,
} from '@univerjs/sheets-conditional-formatting'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import { journalSuppression } from '../../sheets/src/renderer/univer-state'
import { bootGrid, type GridKind } from './helpers/sheetsGridBoot'

const TIMEOUT = 180_000

const SHEET = {
  id: 'sheet-1',
  name: 'Sheet1',
  rowCount: 30,
  columnCount: 10,
  hidden: false,
  showGridLines: true,
  tabColor: null,
  defaultRowHeight: null,
  defaultColumnWidth: null,
  freeze: null,
  columnWidths: [],
  cells: {},
  tables: [],
  protections: [],
  merges: [],
  notes: [],
  pivotTables: [],
  pivotRanges: [],
  sparklines: [],
  showFormulas: false,
  valueCellCount: 0,
  storedCellCount: 0,
}

const FILE = {
  sessionId: '11111111-2222-4333-8444-555555555555',
  path: '/w/book.xlsx',
  name: 'book.xlsx',
  sha256: 'abc123',
  fileBytes: 4096,
  entryCount: 5,
  visuals: [],
  styles: [],
  dxfStyles: [],
  definedNames: [],
  sheets: [SHEET],
} as unknown as WorkbookFile

type Grid = Awaited<ReturnType<typeof bootGrid>>

/** The cell as the renderer reads it, with the styles the interceptors paint on. */
function painted(grid: Grid, row: number, column: number) {
  const worksheet = grid.sheet.getSheet()
  const rawData = worksheet.getCellRaw(row, column)
  const fetch = grid.injector
    .get(SheetInterceptorService)
    .fetchThroughInterceptors(INTERCEPTOR_POINT.CELL_CONTENT, InterceptorEffectEnum.Style)
  return fetch(rawData, {
    unitId: grid.workbook.getId(),
    subUnitId: grid.sheetId,
    row,
    col: column,
    worksheet,
    workbook: grid.workbook.getWorkbook(),
    rawData,
  }) as {
    s?: { bg?: { rgb?: string } }
    dataBar?: unknown
    iconSet?: unknown
  } | null
}

/** A rule the way a file's own rules are installed: not an edit of this session. */
async function installRule(
  grid: Grid,
  rule: Omit<IConditionFormattingRule, 'cfId'>,
): Promise<void> {
  journalSuppression.active = true
  try {
    await grid.runtime.univerAPI.executeCommand(AddCfCommand.id, {
      unitId: grid.workbook.getId(),
      subUnitId: grid.sheetId,
      rule,
    })
  } finally {
    journalSuppression.active = false
  }
}

describe.each(['pc', 'phone'] satisfies GridKind[])(
  'conditional formats paint on the %s grid',
  (kind) => {
    let grid: Grid
    beforeAll(async () => {
      grid = await bootGrid(kind, structuredClone(FILE))
      grid.sheet.getRange('A1:A3').setValues([[10], [50], [100]])
      grid.sheet.getRange('B1:B3').setValues([[1], [2], [3]])
      grid.sheet.getRange('C1:C3').setValues([[1], [2], [3]])
      grid.sheet.getRange('D1:D3').setValues([[1], [2], [3]])
    }, TIMEOUT)
    afterAll(() => grid?.dispose())

    it(
      'fills the cells a highlight rule matches and leaves the others alone',
      async () => {
        await installRule(grid, {
          ranges: [{ startRow: 0, endRow: 2, startColumn: 0, endColumn: 0 }],
          stopIfTrue: false,
          rule: {
            type: CFRuleType.highlightCell,
            subType: CFSubRuleType.number,
            operator: CFNumberOperator.greaterThanOrEqual,
            value: 60,
            style: { bg: { rgb: '#FFC7CE' } },
          },
        })
        expect(painted(grid, 2, 0)?.s?.bg?.rgb).toBe('#FFC7CE')
        expect(painted(grid, 0, 0)?.s?.bg?.rgb).toBeUndefined()
      },
      TIMEOUT,
    )

    it(
      'hands the renderer the cell’s data bar',
      async () => {
        await installRule(grid, {
          ranges: [{ startRow: 0, endRow: 2, startColumn: 1, endColumn: 1 }],
          stopIfTrue: false,
          rule: {
            type: CFRuleType.dataBar,
            isShowValue: true,
            config: {
              min: { type: CFValueType.min },
              max: { type: CFValueType.max },
              isGradient: true,
              positiveColor: '#638EC6',
              nativeColor: '#638EC6',
            },
          },
        })
        expect(painted(grid, 2, 1)?.dataBar).toBeTruthy()
      },
      TIMEOUT,
    )

    it(
      'paints the colour a colour scale gives a cell',
      async () => {
        await installRule(grid, {
          ranges: [{ startRow: 0, endRow: 2, startColumn: 2, endColumn: 2 }],
          stopIfTrue: false,
          rule: {
            type: CFRuleType.colorScale,
            config: [
              { index: 0, color: '#FFFFFF', value: { type: CFValueType.min } },
              { index: 1, color: '#FF0000', value: { type: CFValueType.max } },
            ],
          },
        })
        const top = painted(grid, 2, 2)?.s?.bg?.rgb
        expect(top).toBeTruthy()
        expect(top).not.toBe(painted(grid, 0, 2)?.s?.bg?.rgb)
      },
      TIMEOUT,
    )

    it(
      'hands the renderer the cell’s icon set',
      async () => {
        await installRule(grid, {
          ranges: [{ startRow: 0, endRow: 2, startColumn: 3, endColumn: 3 }],
          stopIfTrue: false,
          rule: {
            type: CFRuleType.iconSet,
            isShowValue: true,
            config: [
              {
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 0 },
                iconType: IIconSetType.threeArrows,
                iconId: '0',
              },
              {
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 33 },
                iconType: IIconSetType.threeArrows,
                iconId: '1',
              },
              {
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 67 },
                iconType: IIconSetType.threeArrows,
                iconId: '2',
              },
            ],
          },
        })
        expect(painted(grid, 2, 3)?.iconSet).toBeTruthy()
      },
      TIMEOUT,
    )

    it(
      'leaves the cell the file holds alone, so a save writes the file’s own format',
      async () => {
        // Reading the painted cell above must not have written the rule's fill into the workbook: the
        // cell keeps no stored style, and what the save sends for it carries no style either.
        expect(grid.raw(2, 0)?.s).toBeUndefined()
        expect(grid.saved(2, 0)?.style).toBeUndefined()
        expect(grid.saved(2, 2)?.style).toBeUndefined()
      },
      TIMEOUT,
    )
  },
)
