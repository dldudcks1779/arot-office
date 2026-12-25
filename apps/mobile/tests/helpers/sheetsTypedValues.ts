// What is typed into a cell with no format, and what the desktop's cell editor makes of it: the value
// and, when it sets one, the number format.
export interface TypedCase {
  readonly text: string
  readonly value: string | number | null
  readonly numberFormat?: string
  readonly formula?: string
}

export const TYPED: readonly TypedCase[] = [
  { text: '12', value: 12 },
  { text: '-3.5', value: -3.5 },
  { text: '+7', value: 7 },
  { text: '.5', value: 0.5 },
  { text: '5.', value: 5 },
  { text: ' 12 ', value: 12 },
  { text: '(5)', value: -5 },
  { text: '1,234', value: 1234, numberFormat: '#,##0' },
  { text: '1,234.50', value: 1234.5, numberFormat: '#,##0.00' },
  { text: '1,2', value: '1,2' },
  { text: '12%', value: 0.12, numberFormat: '0%' },
  { text: '12.5%', value: 0.125, numberFormat: '0.00%' },
  { text: '$12', value: 12, numberFormat: '$#,##0' },
  { text: '₩1,000', value: 1000, numberFormat: '₩#,##0' },
  { text: '1e3', value: 1000, numberFormat: '0.00E+00' },
  { text: '2026-12-02', value: 46358, numberFormat: 'yyyy-mm-dd' },
  { text: '2026/12/2', value: 46358, numberFormat: 'yyyy/m/d' },
  { text: '12:30', value: 12.5 / 24, numberFormat: 'hh:mm' },
  { text: '3:05 PM', value: (15 + 5 / 60) / 24, numberFormat: 'h:mm AM/PM' },
  { text: '2026-12-02 12:30', value: 46358 + 12.5 / 24, numberFormat: 'yyyy-mm-dd hh:mm' },
  { text: '1 2/3', value: '1 2/3' },
  // leading zeros are dropped unless the text is forced
  { text: '007', value: 7 },
  { text: "'007", value: '007' },
  { text: "'12%", value: '12%' },
  // past the digits a number keeps
  { text: '123456789012345', value: 123456789012345 },
  { text: '123456789012345678', value: '123456789012345678' },
  { text: '12345678901234567890', value: '12345678901234567890' },
  // the desktop keeps these as text, too
  { text: 'TRUE', value: 'TRUE' },
  { text: 'false', value: 'FALSE' },
  { text: '#N/A', value: '#N/A' },
  { text: '010-1234-5678', value: '010-1234-5678' },
  { text: '1.2.3', value: '1.2.3' },
  { text: '１２', value: '１２' },
  { text: '십이', value: '십이' },
  { text: '12월', value: '12월' },
  { text: 'abc', value: 'abc' },
  { text: '=1+2', value: null, formula: '=1+2' },
]
