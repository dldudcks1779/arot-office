import type { zh } from './zh'

export const en = {
  inkPen: 'Pen',
  inkPenHint:
    'Write with a pen. Pick fountain pen or ballpoint, width and color under ▾. A fountain pen follows the pressure of a pen tablet',
  inkPenMenu: 'Pen type, width and color',
  inkFountain: 'Fountain pen',
  inkBallpoint: 'Ballpoint',
  inkKind: 'Type',
  inkWidth: 'Width',
  inkColor: 'Color',
  inkHighlighter: 'Hand highlighter',
  inkHighlighterHint:
    'Draw a see-through line by hand that does not snap to text. Rest at the end to make it straight. Right-click for color and width',
  inkTextBox: 'Annotation text box',
  inkTextBoxHint:
    'Add text as an annotation text box. Other PDF apps show it as an annotation, and the document text stays as it is',
  inkEraser: 'Eraser',
  inkEraserHint:
    'Eraser — also erases saved pen writing, shapes and highlights. Signatures and highlights with a memo are left alone',
  inkTextPlaceholder: 'Type text',
  inkTextDone: 'Done',
  inkTextBold: 'Bold',
  inkTextFont: 'Font',
  inkTextSize: 'Font size',
  inkTextColor: 'Text color',
  inkSelectSaved: 'Click to select',
  inkTextUndrawable:
    'This font has no glyph for some characters. Pick another font or remove them.',
  inkRedrawOthers: 'Handwriting from other apps will look slightly different.',
  inkMemoSkip: 'To remove a highlight with a memo, click it and delete it.',
  inkLocked: 'This mark is locked and cannot be changed.',
  inkRepliedWhole: 'Handwriting with replies is always deleted whole.',
  inkRewriteSkipped: 'Pen edits on page {pages} could not be saved and were left as they were',
  inkTextBoxSkipped: 'Annotation text boxes on page {pages} could not be saved',
  inkMarginSkipped: 'Margin changes on page {pages} could not be saved',
  inkMoveSkipped: 'Annotation moves on page {pages} could not be saved',
  inkTextEdit: 'Edit text',
  inkTextBoxReplied:
    'A text box with replies cannot have its text or style changed. You can only move or delete it.',
  inkTextBoxTarget: 'Click to select · drag to move · double-click to edit the text',
  inkTextBoxResize: 'Drag to change the box width',
  inkColorBlack: 'Black',
  inkColorBlue: 'Blue',
  inkColorRed: 'Red',
  inkColorGreen: 'Green',
  inkColorYellow: 'Yellow',
  inkColorPink: 'Pink',
  inkColorOrange: 'Orange',
  inkEngineLoading: 'The handwriting tools are still getting ready. Try again in a moment.',
} satisfies Record<keyof typeof zh, string>
