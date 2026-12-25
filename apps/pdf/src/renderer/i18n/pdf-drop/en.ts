import type { zh } from './zh'

export const en = {
  pdfDropPagesAdded: 'Pages inserted and saved: {n}',
  pdfDropSkipped: 'Files that could not be inserted: {n}',
  pdfDropNone: 'None of the dropped files is a PDF or picture that can be inserted.',
  pdfDropPwBody: '"{name}" is password protected. Enter the password to insert its pages.',
  pdfDropPwSubmit: 'Insert',
} satisfies Record<keyof typeof zh, string>
