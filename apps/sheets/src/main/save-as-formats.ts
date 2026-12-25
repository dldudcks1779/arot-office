// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
/// Save As format list: the workbook's own format first, then every format the
/// open workbook can be copied to (CSV, ODS of the whole workbook, and PDF of
/// the active sheet). A pick of a copy format writes nothing here — the save
/// handler hands the path back so the renderer runs the existing export for it.
/// The open workbook keeps its path and recovery identity. An extensionless
/// pick (from dialogs that do not append the chosen filter's extension, such as
/// some Linux desktops) defaults to the workbook's own format (.xlsx or .xlsm),
/// matching the other editors in the suite.

export type SheetsSaveAsPick =
  | { readonly kind: 'workbook'; readonly path: string }
  | { readonly kind: 'csv'; readonly path: string }
  | { readonly kind: 'ods'; readonly path: string }
  | { readonly kind: 'pdf'; readonly path: string }

type FilterLabel = 'filterXlsx' | 'filterXlsm' | 'filterCsv' | 'filterOds' | 'filterPdfActiveSheet'

/// The dialog's file types. A macro workbook keeps .xlsm as its only workbook
/// type (the untouched VBA parts round-trip through the save); CSV stays off
/// that list as before. ODS and PDF are whole-workbook / active-sheet copies
/// offered on an explicit Save As only: the first Save of a new or converted
/// workbook can be the save-before-close, where a copy pick would write a file
/// and then cancel the close.
export function sheetsSaveAsFilters(
  macroEnabled: boolean,
  offerCopies: boolean,
  label: (key: FilterLabel) => string,
): { name: string; extensions: string[] }[] {
  const copies = offerCopies
    ? [
        { name: label('filterOds'), extensions: ['ods'] },
        { name: label('filterPdfActiveSheet'), extensions: ['pdf'] },
      ]
    : []
  return macroEnabled
    ? [{ name: label('filterXlsm'), extensions: ['xlsm'] }, ...copies]
    : [
        { name: label('filterXlsx'), extensions: ['xlsx'] },
        { name: label('filterCsv'), extensions: ['csv'] },
        ...copies,
      ]
}

/// The suggested path without its workbook extension: with copy formats on
/// offer, the file type chosen in the dialog supplies the extension.
export function sheetsSaveAsSuggestion(defaultPath: string): string {
  return defaultPath.replace(/\.(xlsx|xlsm|xls|csv|tsv|ods)$/i, '')
}

/// What the person picked. A typed .pdf, .ods or .csv selects that copy where
/// it is offered; anything else — including a bare name from dialogs that do
/// not append the chosen filter's extension (some Linux desktops) — defaults to
/// the workbook, whose extension (.xlsx or .xlsm) is added when missing.
export function resolveSheetsSaveAsPick(
  filePath: string,
  macroEnabled: boolean,
  offerCopies: boolean,
): SheetsSaveAsPick {
  const lower = filePath.toLowerCase()
  if (!macroEnabled && /\.xls(?:\.xlsx)?$/i.test(filePath)) {
    return { kind: 'workbook', path: filePath.replace(/\.xls(?:\.xlsx)?$/i, '.xlsx') }
  }
  if (offerCopies && lower.endsWith('.pdf')) return { kind: 'pdf', path: filePath }
  if (offerCopies && lower.endsWith('.ods')) return { kind: 'ods', path: filePath }
  if (!macroEnabled && lower.endsWith('.csv')) return { kind: 'csv', path: filePath }
  const ext = macroEnabled ? 'xlsm' : 'xlsx'
  return {
    kind: 'workbook',
    path: lower.endsWith(`.${ext}`) ? filePath : `${filePath}.${ext}`,
  }
}

/// One-shot authorization of a Save As › PDF target: the save handler records
/// the path the dialog returned for a tab, and the PDF export accepts that
/// exact path once without opening its own dialog.
export class SaveAsExportTargets {
  private readonly targets = new Map<number, string>()

  authorize(wcId: number, filePath: string): void {
    this.targets.set(wcId, filePath)
  }

  take(wcId: number, filePath: string): boolean {
    if (this.targets.get(wcId) !== filePath) return false
    this.targets.delete(wcId)
    return true
  }

  forget(wcId: number): void {
    this.targets.delete(wcId)
  }
}
