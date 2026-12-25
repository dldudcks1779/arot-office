/**
 * What an applied change is called on the change card and the phone's bar, in the app's
 * language. The plan's own labels (`formatOpLabel` and the like) are English and carry colour
 * codes: they are written for the model, so they stay as they are.
 */
import type { FormatChange, StructuralChange } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { t, type StringKey } from '../i18n/locale'

const FORMAT_NAMES: Readonly<Record<string, StringKey>> = {
  bold: 'appBold',
  italic: 'appItalic',
  underline: 'appUnderline',
  strikethrough: 'appStrikethrough',
  fontFamily: 'appFontFamilyTip',
  fontSize: 'appFontSizeTip',
  fontColor: 'appFontColor',
  fillColor: 'appFillColor',
  fill: 'appFillColor',
  numberFormat: 'appCtxNumberFormat',
  horizontalAlign: 'dlgFcHorizontal',
  verticalAlign: 'dlgFcVertical',
  wrapText: 'dlgFcWrapText',
  textRotation: 'dlgFcOrientation',
  indent: 'dlgFcIndent',
  border: 'appBorders',
}
/** Settings whose value says more than their name; a colour is seen on the cells themselves. */
const VALUE_SHOWN: ReadonlySet<string> = new Set([
  'fontFamily',
  'fontSize',
  'numberFormat',
  'indent',
])

export function formatChangeText(change: Pick<FormatChange, 'format' | 'label'>): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(change.format)) {
    const name = FORMAT_NAMES[key]
    if (value === undefined || !name) continue
    const off =
      value === null ||
      value === false ||
      (key === 'border' && (value as { type?: string }).type === 'none')
    if (off) parts.push(`${t(name)}: ${t('appNone')}`)
    else parts.push(VALUE_SHOWN.has(key) ? `${t(name)} ${String(value)}` : t(name))
  }
  return parts.length > 0 ? [...new Set(parts)].join(', ') : change.label
}

const span = (first: number, count = 1): string =>
  count > 1 ? `${first}–${first + count - 1}` : `${first}`
/** A run of columns is named by its first one; how many follow it in brackets. */
const columns = (first: string, count = 1): string => (count > 1 ? `${first} (${count})` : first)

/** The kinds of change an AI makes on either platform; the others keep the plan's label. */
export function structuralChangeText(change: StructuralChange): string {
  const { op, label } = change
  switch (op.op) {
    case 'insert_rows':
      return `${t('appInsertRow')} ${span(op.row, op.count)}`
    case 'delete_rows':
      return `${t('appDeleteRow')} ${span(op.row, op.count)}`
    case 'insert_cols':
      return `${t('appInsertCol')} ${columns(op.column, op.count)}`
    case 'delete_cols':
      return `${t('appDeleteCol')} ${columns(op.column, op.count)}`
    case 'set_row_height':
      return `${t('appRowHeight')} ${span(op.row, op.count)}`
    case 'set_col_width':
      return `${t('appColWidth')} ${columns(op.column, op.count)}`
    case 'merge_cells':
      return t('appMergeCells')
    case 'unmerge_cells':
      return t('appUnmergeCells')
    case 'sort_range':
      return `${t('appSort')} ${op.byColumn} ${op.order === 'asc' ? '↑' : '↓'}`
    case 'clear_range':
      return t('appClearContents')
    case 'find_replace':
      return `${op.find} → ${op.replace}`
    case 'copy_range':
      return `${t('appVisualCopy')} ${op.source} → ${op.target}`
    case 'set_freeze':
      return t('appFreezePanes')
    case 'set_filter':
      return t('appFilter')
    case 'clear_filter':
      return t('appCtxClearFilter')
    case 'set_hyperlink':
      return t(op.target === null ? 'dlgHyperlinkRemove' : 'dlgHyperlinkTitle')
    case 'add_conditional_format':
      return t('appConditionalFormatting')
    case 'set_data_validation':
      return t('appDataValidation')
    case 'add_defined_name':
      return `${t('appDefineName')} ${op.name}`
    case 'set_page_setup':
      return t('appGroupPageSetup')
    case 'delete_sheet':
      return t('dlgSheetDeleteTitle')
    default:
      return label
  }
}
