// Icons of track T1 sheets. Draw them with SvgIcon from './svgIcon' (not from MobileIcons, which
// imports this folder's index). File-type pictures go in the map below.
import fileXlsxSvg from '../../editors/sheets/assets/file-xlsx.svg'
import { SvgIcon, type IconProps } from './svgIcon'
import type { DocTypeIconMap } from './types'

/**
 * The spreadsheet file picture (the desktop's file-xlsx.svg, made by
 * tools/gen-file-association-icons.mjs); like the desktop, .xlsm, .xls and
 * .csv share it.
 */
export const sheetsDocTypeIcons: DocTypeIconMap = {
  xlsx: fileXlsxSvg,
  xlsm: fileXlsxSvg,
  xls: fileXlsxSvg,
  csv: fileXlsxSvg,
}

/** Grid with its top row held (freeze top row). */
export function IconFreezeRow(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="M3.5 9h17" strokeWidth={2.6} />
      <path d="M9.5 9v11.5M15 9v11.5M3.5 14.5h17" />
    </SvgIcon>
  )
}

/** Grid with its first column held (freeze first column). */
export function IconFreezeColumn(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="M9 3.5v17" strokeWidth={2.6} />
      <path d="M9 9.5h11.5M9 15h11.5M14.5 3.5v17" />
    </SvgIcon>
  )
}

/** Plain grid (no frozen panes). */
export function IconUnfreeze(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="M3.5 9.5h17M3.5 15h17M9.5 3.5v17M15 3.5v17" />
    </SvgIcon>
  )
}

/** Edit toolbar [셀 서식]: a letter over a cell's fill line. */
export function IconCellFormat(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5.5 15 10 4h1l4.5 11" />
      <path d="M7.2 11h6.6" />
      <path d="M4 19.5h16" strokeWidth={2.6} />
    </SvgIcon>
  )
}

/** Edit toolbar [행·열]: a row and a column with a plus. */
export function IconRowsColumns(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="3.5" width="12" height="12" rx="1.5" />
      <path d="M3.5 9.5h12M9.5 3.5v12" />
      <path d="M18.5 15v6M15.5 18h6" />
    </SvgIcon>
  )
}

/** Edit toolbar [정렬·필터]: a funnel beside sort arrows. */
export function IconSortFilter(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3.5 5h10l-3.8 5v6l-2.4 1.5V10z" />
      <path d="M18 4v15M15 16l3 3 3-3" />
    </SvgIcon>
  )
}

/** Edit toolbar [삽입]: a box with a plus. */
export function IconInsertCells(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="M12 8v8M8 12h8" />
    </SvgIcon>
  )
}

/** Find (and replace) in the workbook. */
export function IconFindCells(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </SvgIcon>
  )
}

/** A row that opens a list (picker rows of the format sheet). */
export function IconChevronNext(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m9.5 6 6 6-6 6" />
    </SvgIcon>
  )
}

/** Back from a list to its sheet. */
export function IconChevronPrevious(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m14.5 6-6 6 6 6" />
    </SvgIcon>
  )
}

/** Cell menu: cut selection. */
export function IconCutCell(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="6.5" cy="6.5" r="2.5" />
      <path d="M8.5 8 19 18.5M8.5 16 19 5.5" />
    </SvgIcon>
  )
}

/** Cell menu: copy selection. */
export function IconCopyCell(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="8.5" y="8.5" width="11" height="12" rx="1.5" />
      <path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5h-8A1.5 1.5 0 0 0 4.5 5.5v9A1.5 1.5 0 0 0 6 16h2.5" />
    </SvgIcon>
  )
}

/** Cell menu: paste into selection. */
export function IconPasteCell(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="5" y="5" width="14" height="15.5" rx="2" />
      <path d="M9 5V3.5h6V5" />
      <path d="M9 11h6M9 15h4" />
    </SvgIcon>
  )
}

/** Cell menu: paste special options. */
export function IconPasteSpecial(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="4.5" y="5" width="12.5" height="15" rx="2" />
      <path d="M8.5 5V3.5h4.5V5" />
      <path d="M19 10v6M16 13h6" />
    </SvgIcon>
  )
}

/** Cell menu: clear contents, formats or all. */
export function IconClearCells(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="m14.5 5 5 5-8 8H7l-3-3z" />
      <path d="M11 18h9" />
    </SvgIcon>
  )
}

/** Conditional formatting: grid with highlighted rule bars. */
export function IconConditionalFormat(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M3.5 9.5h17M3.5 14.5h17M10 4v16" />
      <path d="M12.5 7h5.5M12.5 12h4M12.5 17h5.5" strokeWidth={2.4} />
    </SvgIcon>
  )
}

/** Conditional formatting: raise rule priority. */
export function IconMoveUp(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />
    </SvgIcon>
  )
}

/** Conditional formatting: lower rule priority. */
export function IconMoveDown(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" />
    </SvgIcon>
  )
}

/** Conditional formatting: delete rule. */
export function IconTrashRule(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 7h15M9.5 4h5v3h-5z" />
      <path d="M7 7v12a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 19V7" />
      <path d="M10.5 11v6M13.5 11v6" />
    </SvgIcon>
  )
}

/** Conditional formatting: add a new rule. */
export function IconPlusRule(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 5v14M5 12h14" />
    </SvgIcon>
  )
}

/** Cell menu: shift cells in a direction. */
export function IconShiftCells(
  props: IconProps & { readonly direction: 'right' | 'down' | 'left' | 'up' },
) {
  const { direction, ...rest } = props
  const arrow =
    direction === 'right'
      ? 'M6 12h12M13.5 7.5 18 12l-4.5 4.5'
      : direction === 'left'
        ? 'M18 12H6M10.5 7.5 6 12l4.5 4.5'
        : direction === 'down'
          ? 'M12 6v12M7.5 13.5 12 18l4.5-4.5'
          : 'M12 18V6M7.5 10.5 12 6l4.5 4.5'
  return (
    <SvgIcon {...rest}>
      <path d={arrow} />
    </SvgIcon>
  )
}
