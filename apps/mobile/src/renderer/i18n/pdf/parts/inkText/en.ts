import type { zh } from './zh'

export const en = {
  pdfInkTextHint:
    'Tap an empty spot to add a text box. Drag a text box to move it, tap it to edit; tap document text to change it in place.',
  pdfInkTextResize: 'Drag to change the box width',
  pdfInkTextRedrawOthers:
    'Text boxes from other apps are redrawn and will look slightly different.',
  pdfInkTextReplied:
    'A text box with replies cannot have its text or style changed. You can only move or delete it.',
} as const satisfies Record<keyof typeof zh, string>
