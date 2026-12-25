import type { zh } from './zh'

export const en = {
  pdfRedactTitle: 'Permanent redaction',
  pdfRedactModeGroup: 'Redaction mode',
  pdfRedactModeText: 'Text',
  pdfRedactModeRect: 'Box',
  pdfRedactModeFind: 'Find',
  pdfRedactCount: '{count} marked',
  pdfRedactCountEmpty: 'None marked',
  pdfRedactClearAll: 'Clear all',
  pdfRedactApply: 'Apply',
  pdfRedactClose: 'Close redaction',
  pdfRedactMarkAction: 'Mark to redact',
  pdfRedactDeleteMark: 'Remove mark',
  pdfRedactMarkLabel: 'Redaction mark {index}',
  pdfRedactResizeCorner: 'Resize redaction area',
  pdfRedactTooSmall: 'Draw a slightly larger area to redact.',
  pdfRedactNoTextOnPage: 'This page has no selectable text. Draw a box to redact instead.',
  pdfRedactCapReached:
    'Up to 500 areas can be applied at once. Apply the first 500 marks, then continue redacting the rest.',
  pdfRedactStructureBlocked:
    'Page structure cannot be changed while redaction marks are pending. Apply or clear them first.',
  pdfRedactFindTitle: 'Find and redact',
  pdfRedactFindPlaceholder: 'Enter text to redact',
  pdfRedactFindRun: 'Search',
  pdfRedactFindMatchCase: 'Match case',
  pdfRedactFindWholeWord: 'Whole word',
  pdfRedactFindScanning: 'Searching document… ({scanned}/{total})',
  pdfRedactFindStop: 'Stop',
  pdfRedactFindEmptyQuery: 'Enter text to search across the entire document.',
  pdfRedactFindNoHits: 'No matching text found.',
  pdfRedactFindNoTextLayer:
    'This document has no text layer to search. Draw boxes directly to redact.',
  pdfRedactFindSwitchRect: 'Redact with box',
  pdfRedactFindPageHeader: 'Page {page}',
  pdfRedactFindSelectAll: 'Select all',
  pdfRedactFindMarkSelected: 'Mark {count} selected',
  pdfRedactFindMarkAll: 'Mark all ({count})',
  pdfRedactSaveFirstTitle: 'Save other edits first?',
  pdfRedactSaveFirstBody: 'Save your other pending edits before applying permanent redaction.',
  pdfRedactSaveFirstConfirm: 'Save and continue',
  pdfRedactConfirmTitle: 'Apply permanent redaction',
  pdfRedactConfirmSummary: 'Permanently remove {count} area(s) across {pages} page(s).',
  pdfRedactConfirmIrreversible:
    'Once applied, text, images, and annotations in the marked areas are permanently removed and cannot be recovered.',
  pdfRedactConfirmResidualGeneral:
    'Text in document properties (title, author), bookmarks, and embedded attachments is not removed by area redaction.',
  pdfRedactConfirmResidualFound: 'Warning: “{term}” still appears in {channels}.',
  pdfRedactConfirmAttachments:
    'This document contains {count} embedded attachment(s) that will not be removed.',
  pdfRedactConfirmSaveNew:
    'The original file stays untouched. A new file ({name}) will be saved and opened.',
  pdfRedactConfirmSaveInPlace:
    'Changes will be applied directly to this redacted copy and cannot be undone.',
  pdfRedactConfirmApply: 'Apply permanent redaction',
  pdfRedactChannelTitle: 'document title',
  pdfRedactChannelAuthor: 'author',
  pdfRedactChannelSubject: 'subject',
  pdfRedactChannelKeywords: 'keywords',
  pdfRedactChannelCreator: 'creator',
  pdfRedactChannelProducer: 'producer',
  pdfRedactChannelXmp: 'XMP metadata',
  pdfRedactChannelOutline: 'bookmarks',
  pdfRedactProgressTitle: 'Applying permanent redaction',
  pdfRedactStageChecking: 'Checking file…',
  pdfRedactStageApplying: 'Removing content permanently…',
  pdfRedactStageSaving: 'Saving file…',
  pdfRedactAppliedNew: 'Permanent redaction applied and saved as a new file.',
  pdfRedactAppliedCopy: 'Permanent redaction applied to this copy.',
  pdfRedactErrFormField:
    'Cannot redact over form fields. Use [⋯] › Save As › “Flatten to page” first, then redact that copy.',
  pdfRedactErrSharedImage:
    'Redaction over an image shared across multiple places is blocked for safety.',
  pdfRedactErrFormXObject:
    'Content inside an image Form XObject cannot be safely redacted and was blocked.',
  pdfRedactErrOom:
    'Not enough device memory to complete redaction. Close other apps or redact fewer areas at a time.',
  pdfRedactErrFailed:
    'Could not apply permanent redaction. Your original file and marks are unchanged.',
  pdfRedactErrSameTarget:
    'Cannot overwrite the original file. Please choose a different file name.',
  pdfRedactSaveStructureFirst:
    'You have unsaved page structure changes. Save them first before starting permanent redaction.',
  pdfRedactMarksClearedAfterStructureSave:
    'Page structure changed, so previous redaction marks were cleared. Please mark the areas again.',
  pdfRedactFindSkipped:
    '{count} match(es) could not be covered automatically and were excluded. Please redact them with a box.',
  pdfRedactPostCheckResidual:
    'Warning: text marked for redaction (“{terms}”) still appears on the redacted page(s). Please inspect and redact with a box.',
  pdfRedactLeaveTitle: 'Discard pending redaction marks?',
  pdfRedactLeaveBody:
    'You have {count} unapplied redaction mark(s). Leaving without applying leaves the original content intact.',
  pdfRedactLeaveContinue: 'Keep marking',
  pdfRedactLeaveDiscard: 'Discard and leave',
} as const satisfies Record<keyof typeof zh, string>
