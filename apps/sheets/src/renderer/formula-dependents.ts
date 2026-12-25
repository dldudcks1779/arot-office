/**
 * Which formula cells a set of changed cells reaches, directly or through
 * other formulas, on any sheet. Read from the formula texts alone, so it
 * answers for formulas the screen's engine does not hold.
 */
import {
  cellKey,
  containsUnresolvedNames,
  hasUntrackedReference,
  parseFormulaReferences,
  usedDefinedNames,
  type ClosureRange,
} from './formula-closure'

export interface FormulaCellText {
  readonly sheetId: string
  readonly row: number
  readonly column: number
  /** undefined: a formula cell whose text is not at hand */
  readonly formula: string | undefined
}

export interface ChangedArea extends ClosureRange {
  readonly sheetId: string
}

export interface FormulaSources {
  /** sheet name as the formulas spell it, lowercased, to sheet id */
  readonly sheetIds: ReadonlyMap<string, string>
  /** lowercased defined name to the bodies of its definitions (one per scope) */
  readonly names: ReadonlyMap<string, readonly string[]>
}

export interface DependentFormulas {
  /** formulas whose written references reach a change */
  readonly reached: ReadonlySet<FormulaCellText>
  /**
   * Formulas that may read cells their text does not name (OFFSET, INDIRECT,
   * table columns, other workbooks), or whose text is unknown. No reference
   * says whether a change reaches them, so they are always counted in.
   */
  readonly unknown: ReadonlySet<FormulaCellText>
}

/** Referenced areas up to this many cells are looked up cell by cell. */
const SMALL_AREA = 64
const ROW_BUCKET = 256
const LAST_ROW = 1_048_575
const LAST_COLUMN = 16_383

interface ReferencedArea extends ClosureRange {
  readonly readers: FormulaCellText[]
  done: boolean
}

interface SheetReferences {
  readonly areas: Map<string, ReferencedArea>
  readonly small: Map<number, ReferencedArea[]>
  /** larger areas by the row bands they cover; whole columns are in `tall` */
  readonly bands: Map<number, ReferencedArea[]>
  readonly tall: ReferencedArea[]
}

const areaCells = (area: ClosureRange): number =>
  (area.endRow - area.startRow + 1) * (area.endColumn - area.startColumn + 1)

const overlaps = (left: ClosureRange, right: ClosureRange): boolean =>
  left.startRow <= right.endRow &&
  right.startRow <= left.endRow &&
  left.startColumn <= right.endColumn &&
  right.startColumn <= left.endColumn

function unquoted(qualifier: string): string {
  return (
    qualifier.startsWith("'") ? qualifier.slice(1, -1).replaceAll("''", "'") : qualifier
  ).toLowerCase()
}

/** The areas a formula names, with those of the defined names it uses; null when some cannot be told. */
function referencedAreas(
  formula: string,
  sheetId: string,
  sources: FormulaSources,
): ChangedArea[] | null {
  const areas: ChangedArea[] = []
  const texts = [formula]
  const seen = new Set<string>()
  for (let index = 0; index < texts.length; index += 1) {
    const text = texts[index]!
    if (containsUnresolvedNames(text, sources.names) || hasUntrackedReference(text)) return null
    for (const { qualifier, token } of parseFormulaReferences(text)) {
      const target = qualifier === undefined ? sheetId : sources.sheetIds.get(unquoted(qualifier))
      if (target === undefined) return null
      areas.push({
        sheetId: target,
        startRow: token.startRow ?? 0,
        endRow: token.endRow ?? LAST_ROW,
        startColumn: token.startColumn ?? 0,
        endColumn: token.endColumn ?? LAST_COLUMN,
      })
    }
    if (sources.names.size === 0) continue
    for (const name of usedDefinedNames(text)) {
      if (seen.has(name)) continue
      seen.add(name)
      texts.push(...(sources.names.get(name) ?? []))
    }
  }
  return areas
}

export function dependentFormulas(
  formulas: Iterable<FormulaCellText>,
  changed: readonly ChangedArea[],
  sources: FormulaSources,
): DependentFormulas {
  const bySheet = new Map<string, SheetReferences>()
  const unknown = new Set<FormulaCellText>()
  for (const cell of formulas) {
    const areas =
      cell.formula === undefined ? null : referencedAreas(cell.formula, cell.sheetId, sources)
    if (!areas) {
      unknown.add(cell)
      continue
    }
    for (const area of areas) {
      let sheet = bySheet.get(area.sheetId)
      if (!sheet) {
        sheet = { areas: new Map(), small: new Map(), bands: new Map(), tall: [] }
        bySheet.set(area.sheetId, sheet)
      }
      const key = `${area.startRow}:${area.endRow}:${area.startColumn}:${area.endColumn}`
      const known = sheet.areas.get(key)
      if (known) {
        known.readers.push(cell)
        continue
      }
      const entry: ReferencedArea = {
        startRow: area.startRow,
        endRow: area.endRow,
        startColumn: area.startColumn,
        endColumn: area.endColumn,
        readers: [cell],
        done: false,
      }
      sheet.areas.set(key, entry)
      if (areaCells(entry) <= SMALL_AREA) {
        for (let row = entry.startRow; row <= entry.endRow; row += 1) {
          for (let column = entry.startColumn; column <= entry.endColumn; column += 1) {
            const at = cellKey(row, column)
            const list = sheet.small.get(at)
            if (list) list.push(entry)
            else sheet.small.set(at, [entry])
          }
        }
      } else if (entry.endRow === LAST_ROW) {
        sheet.tall.push(entry)
      } else {
        const last = Math.floor(entry.endRow / ROW_BUCKET)
        for (let band = Math.floor(entry.startRow / ROW_BUCKET); band <= last; band += 1) {
          const list = sheet.bands.get(band)
          if (list) list.push(entry)
          else sheet.bands.set(band, [entry])
        }
      }
    }
  }

  const reached = new Set<FormulaCellText>()
  const pending: FormulaCellText[] = [...unknown]
  const hit = (area: ReferencedArea): void => {
    if (area.done) return
    area.done = true
    for (const reader of area.readers) {
      if (reached.has(reader)) continue
      reached.add(reader)
      if (!unknown.has(reader)) pending.push(reader)
    }
  }
  for (const area of changed) {
    const sheet = bySheet.get(area.sheetId)
    if (!sheet) continue
    if (areaCells(area) <= SMALL_AREA) touch(sheet, area, hit)
    else for (const entry of sheet.areas.values()) if (overlaps(entry, area)) hit(entry)
  }
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const sheet = bySheet.get(next.sheetId)
    if (!sheet) continue
    touch(
      sheet,
      {
        startRow: next.row,
        endRow: next.row,
        startColumn: next.column,
        endColumn: next.column,
      },
      hit,
    )
  }
  return { reached, unknown }
}

/** Hits every referenced area that holds a cell of the (small) changed area. */
function touch(
  sheet: SheetReferences,
  changed: ClosureRange,
  hit: (area: ReferencedArea) => void,
): void {
  for (let row = changed.startRow; row <= changed.endRow; row += 1) {
    for (let column = changed.startColumn; column <= changed.endColumn; column += 1) {
      for (const area of sheet.small.get(cellKey(row, column)) ?? []) hit(area)
    }
  }
  const last = Math.floor(changed.endRow / ROW_BUCKET)
  for (let band = Math.floor(changed.startRow / ROW_BUCKET); band <= last; band += 1) {
    for (const area of sheet.bands.get(band) ?? []) {
      if (!area.done && overlaps(area, changed)) hit(area)
    }
  }
  for (const area of sheet.tall) if (!area.done && overlaps(area, changed)) hit(area)
}
