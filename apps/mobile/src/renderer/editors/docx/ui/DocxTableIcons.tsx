import type { ReactNode } from 'react'
import { Icon } from '../../../ds'

/** Table drawn small on one side, the plus of an insert on the other. */
const insertShapes = {
  rowBefore: (
    <>
      <rect x="4" y="12" width="16" height="8" rx="1.5" />
      <path d="M12 12v8M12 3v6M9 6h6" />
    </>
  ),
  rowAfter: (
    <>
      <rect x="4" y="4" width="16" height="8" rx="1.5" />
      <path d="M12 4v8M12 15v6M9 18h6" />
    </>
  ),
  columnBefore: (
    <>
      <rect x="12" y="4" width="8" height="16" rx="1.5" />
      <path d="M12 12h8M3 12h6M6 9v6" />
    </>
  ),
  columnAfter: (
    <>
      <rect x="4" y="4" width="8" height="16" rx="1.5" />
      <path d="M4 12h8M15 12h6M18 9v6" />
    </>
  ),
} satisfies Record<string, ReactNode>

/** Insert a row or a column; the column pictures turn with the writing direction. */
export function IconTableInsert({ place }: { readonly place: keyof typeof insertShapes }) {
  return (
    <Icon size="m" className={place.startsWith('column') ? 'docx-icon-inline' : undefined}>
      {insertShapes[place]}
    </Icon>
  )
}

const deleteShapes = {
  row: <path d="M4 5h16v5H4zM9 15l6 6M15 15l-6 6" />,
  column: <path d="M5 4h5v16H5zM15 9l6 6M21 9l-6 6" />,
  table: (
    <>
      <path d="M12 20H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 4h14a1.5 1.5 0 0 1 1.5 1.5V12M3.5 10h17M10 4v16" />
      <path d="M15.5 15.5l5 5M20.5 15.5l-5 5" />
    </>
  ),
} satisfies Record<string, ReactNode>

/** Delete a row, a column or the table. */
export function IconTableDelete({ part }: { readonly part: keyof typeof deleteShapes }) {
  return (
    <Icon size="m" className={part === 'column' ? 'docx-icon-inline' : undefined}>
      {deleteShapes[part]}
    </Icon>
  )
}
