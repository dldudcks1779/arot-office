/**
 * The values an AI plan writes into cells under a data-validation rule of the "stop" kind, judged before
 * the plan is applied: a refused value refuses the plan, which is told why, as a protected sheet does
 * (protectedPlan.ts). The cell editor's way, taking a value back after it was written, would have to pick
 * one write out of the run's undo entry.
 *
 * Judged as typing is: every written value, blank ones too, and the header names a new table writes.
 * Formulas are not (their result is not known yet), nor what a fill, a copy or a move brings, which is
 * pasting, and pasting is not judged on the desktop or in Excel either. The judging waits for the rules;
 * `stillHolds` tells, at the moment the plan lands, whether the rules it was judged by are still the same.
 */
import { CellValueType, DataValidationErrorStyle, UniverInstanceType } from '@univerjs/core'
import {
  IUniverInstanceService,
  type ICellData,
  type IDataValidationRule,
  type Workbook,
} from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { columnLabel, parseAddress, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { ChangePlan } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'
import { excelAcceptsEntry } from '../../../../../../sheets/src/renderer/data-validation-defaults'
import type {
  LazyWorkbookState,
  UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'

export interface PlanValidation {
  /** For the model, when a value is refused; null when none is. */
  readonly refusal: string | null
  /** Whether the rules of the judged cells are still the ones they were judged by. */
  stillHolds(): boolean
}

interface Written {
  readonly sheetId: string
  readonly row: number
  readonly column: number
  readonly value: string | number | boolean | null
}

/** The header names `add_table` writes (workbook-ops.ts `applyAiTableAdd`): blank or repeated ones. */
function tableHeaders(
  unit: Workbook,
  op: { sheetId?: string; range?: string },
): readonly Written[] {
  const worksheet = op.sheetId ? unit.getSheetBySheetId(op.sheetId) : null
  if (!worksheet || !op.range || !op.sheetId) return []
  const { startRow, startColumn, endColumn } = parseRange(op.range)
  const written: Written[] = []
  const used = new Set<string>()
  for (let column = startColumn; column <= endColumn; column += 1) {
    const raw = String(worksheet.getCellRaw(startRow, column)?.v ?? '')
      .trim()
      .slice(0, 255)
    const base = raw.length === 0 ? `Column${column - startColumn + 1}` : raw
    let name = base
    for (let suffix = 2; used.has(name.toLowerCase()); suffix += 1) name = `${base}${suffix}`
    used.add(name.toLowerCase())
    if (name !== raw) written.push({ sheetId: op.sheetId, row: startRow, column, value: name })
  }
  return written
}

/** The cell a plan's value makes, as the entry check reads one. */
function planCell(value: Written['value']): ICellData | null {
  if (value === null || value === '') return null
  if (typeof value === 'boolean') return { v: value ? 1 : 0, t: CellValueType.BOOLEAN }
  return { v: value, t: typeof value === 'number' ? CellValueType.NUMBER : CellValueType.STRING }
}

/** Marks the questions asked for a plan (Univer asks the same validators for its own drawing). */
export const ASKED_FOR_PLAN = 'askedForPlan'

const NO_RULES: PlanValidation = { refusal: null, stillHolds: () => true }

export async function validatePlan(
  plan: Pick<ChangePlan, 'cellChanges' | 'structuralChanges'>,
  runtime: UniverRuntime,
  state: LazyWorkbookState | null = null,
): Promise<PlanValidation> {
  const injector = runtime.univer.__getInjector()
  // without the validation plugins (tests of other things) there are no rules
  if (!injector.has(SheetDataValidationModel)) return NO_RULES
  const model = injector.get(SheetDataValidationModel)
  const validators = injector.get(DataValidatorRegistryService)
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const unit = workbook
    ? injector
        .get(IUniverInstanceService)
        .getUnit<Workbook>(workbook.getId(), UniverInstanceType.UNIVER_SHEET)
    : null
  if (!unit) return NO_RULES
  const unitId = unit.getUnitId()
  const writes: Written[] = []
  for (const { sheetId, address, after } of plan.cellChanges) {
    if (after.formula) continue
    const { row, column } = parseAddress(address)
    writes.push({ sheetId, row, column, value: after.value ?? null })
  }
  for (const { op } of plan.structuralChanges) {
    if (op.op === 'add_table') writes.push(...tableHeaders(unit, op))
  }
  const ruleAt = ({ sheetId, row, column }: Written): IDataValidationRule | undefined => {
    const rule = model.getRuleByLocation(unitId, sheetId, row, column)
    return rule?.errorStyle === DataValidationErrorStyle.STOP ? rule : undefined
  }
  const judgedBy = writes.map((write) => [write, JSON.stringify(ruleAt(write) ?? null)] as const)
  const refused: string[] = []
  for (const write of writes) {
    const rule = ruleAt(write)
    const validator = rule && validators.getValidatorItem(rule.type)
    const worksheet = unit.getSheetBySheetId(write.sheetId)
    if (!rule || !validator || !worksheet) continue
    const { sheetId, row, column, value } = write
    // what Excel takes and Univer's validators would not, as for typing
    if (excelAcceptsEntry(rule, planCell(value), { workbook: unit, sheetId, state })) continue
    const valid = await validator
      .validator(
        {
          // a blank as typing hands it over
          value: value ?? '',
          interceptValue: value ?? '',
          unitId,
          subUnitId: sheetId,
          row,
          column,
          worksheet,
          workbook: unit,
          t: typeof value === 'number' ? CellValueType.NUMBER : CellValueType.STRING,
          [ASKED_FOR_PLAN]: true,
        } as never,
        rule,
      )
      // a rule that fails is no refusal, as for typing
      .catch(() => true)
    if (!valid) {
      const where = `${worksheet.getName()}!${columnLabel(column)}${row + 1}`
      const why = validator.getRuleFinalError(rule, {
        row,
        col: column,
        unitId,
        subUnitId: sheetId,
      })
      refused.push(`${where}: ${why}`)
    }
  }
  return {
    refusal:
      refused.length === 0
        ? null
        : `Refused by the data validation of these cells (the workbook is unchanged): ${refused.join('; ')}`,
    stillHolds: () =>
      judgedBy.every(([write, rule]) => JSON.stringify(ruleAt(write) ?? null) === rule),
  }
}
