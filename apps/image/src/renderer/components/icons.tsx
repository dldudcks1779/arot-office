/** One set of line icons on a 20-unit grid with a 1.5 stroke, like the other editors' own sets. */
import type { ReactElement } from 'react'

const PATHS = {
  save: 'M3.75 4.75a1 1 0 0 1 1-1H13l3.25 3.25v8.25a1 1 0 0 1-1 1H4.75a1 1 0 0 1-1-1zM6.75 3.75v3.5h5.5v-3.5M6.25 16.25v-4.5h7.5v4.5',
  undo: 'M7.25 4.75 3.75 8.25l3.5 3.5M3.75 8.25h8.5a4 4 0 0 1 0 8h-4',
  redo: 'M12.75 4.75l3.5 3.5-3.5 3.5M16.25 8.25h-8.5a4 4 0 0 0 0 8h4',
  crop: 'M6.25 2.75v10a1 1 0 0 0 1 1h10M2.75 6.25h10a1 1 0 0 1 1 1v10',
  turn: 'M15.75 10a5.75 5.75 0 1 1-1.7-4.05l1.7 1.7M15.75 3.75v4h-4',
  resize: 'M3.75 8.25v-4.5h4.5M16.25 11.75v4.5h-4.5M3.75 3.75l5 5M16.25 16.25l-5-5',
  adjust: 'M4.25 6.25h5.5M13.75 6.25h2M4.25 13.75h2M10.25 13.75h5.5M11.75 4.5v3.5M8.25 12v3.5',
  cutout:
    'M10 10.25a3 3 0 1 0 0-6 3 3 0 0 0 0 6M4.5 16.25a5.5 5.5 0 0 1 11 0M2.75 5.5v-2.75H5.5M17.25 5.5v-2.75H14.5',
  text: 'M4.25 6V4.25h11.5V6M10 4.25v11.5M7.75 15.75h4.5',
  arrow: 'M4.25 15.75 15.75 4.25M9 4.25h6.75V11',
  box: 'M3.75 5.75h12.5v8.5H3.75z',
  erase:
    'M8.25 16.25 3.9 11.9a1 1 0 0 1 0-1.4l6.6-6.6a1 1 0 0 1 1.4 0l4.2 4.2a1 1 0 0 1 0 1.4l-6.75 6.75zM7.25 7.25l5.5 5.5M8.25 16.25h8',
  number: 'M10 16.75a6.75 6.75 0 1 0 0-13.5 6.75 6.75 0 0 0 0 13.5M8.5 8l1.75-1.25v6.5',
  pen: 'M4 16l.75-3.5 8.5-8.5a1.4 1.4 0 0 1 2 0l.75.75a1.4 1.4 0 0 1 0 2L7.5 15.25zM11.75 5.5l2.75 2.75',
  marker: 'M7.5 10.5l5.25-6.75 3.5 3.5-6.75 5.25zM7.5 10.5 5.75 12.25l2 2L9.5 12.5M3.75 16.75h12.5',
  mosaic:
    'M3.75 3.75h4.25v4.25H3.75zM12 3.75h4.25v4.25H12zM8 8h4v4H8zM3.75 12H8v4.25H3.75zM12 12h4.25v4.25H12z',
  faces:
    'M3.75 7V4.75a1 1 0 0 1 1-1H7M13 3.75h2.25a1 1 0 0 1 1 1V7M16.25 13v2.25a1 1 0 0 1-1 1H13M7 16.25H4.75a1 1 0 0 1-1-1V13M8 8.25v.5M12 8.25v.5M7.5 11.75a3.5 3.5 0 0 0 5 0',
  many: 'M6.75 3.75h9.5v9.5h-9.5zM3.75 6.75v9.5h9.5M6.75 11.25l2.75-2.75 2.25 2.25 1.5-1.5 3 3',
  close: 'M5.25 5.25l9.5 9.5M14.75 5.25l-9.5 9.5',
  info: 'M10 16.75a6.75 6.75 0 1 0 0-13.5 6.75 6.75 0 0 0 0 13.5M10 9.25v4M10 6.75v.01',
  previous: 'M12 4.75 6.75 10 12 15.25',
  next: 'M8 4.75 13.25 10 8 15.25',
  plus: 'M10 4.75v10.5M4.75 10h10.5',
  minus: 'M4.75 10h10.5',
  fit: 'M3.75 7.25v-3.5h3.5M16.25 7.25v-3.5h-3.5M3.75 12.75v3.5h3.5M16.25 12.75v3.5h-3.5',
  turnLeft: 'M4.25 4.25v4h4M4.25 8.25A6 6 0 1 1 4.5 12.5',
  turnRight: 'M15.75 4.25v4h-4M15.75 8.25A6 6 0 1 0 15.5 12.5',
  flipAcross: 'M10 3.25v13.5M7.25 5.75v8.5H3.25zM12.75 5.75v8.5h4z',
  flipDown: 'M3.25 10h13.5M5.75 7.25h8.5V3.25zM5.75 12.75h8.5v4z',
  copy: 'M7.25 7.25h9v9h-9zM12.75 7.25v-3.5h-9v9h3.5',
  paste:
    'M7.25 4.25h-2a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h9.5a1 1 0 0 0 1-1v-10a1 1 0 0 0-1-1h-2M7.25 3.25h5.5v2.5h-5.5zM10 8.5v5M7.5 11h5',
  trash: 'M4.25 5.75h11.5M8 5.75v-2h4v2M5.75 5.75l.75 10.5h7l.75-10.5',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }): ReactElement {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
