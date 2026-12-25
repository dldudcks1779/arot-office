import type { zh } from './zh'

export const en = {
  scanInsertEntry: 'Scan to insert',
  scanInsertTitle: 'Scan to insert',
  scanInsertStartHint: 'Scanned pages are inserted into this PDF and discarded when closed.',
  scanInsertAction: 'Insert',
  scanInsertPageSizeHint:
    'Inserted pages match the size of the previous page (or the next page when inserted at the start).',
  scanInsertSheetCount: 'Insert {n} scanned pages.',
  scanInsertPreparing: 'Preparing scanned pages…',
  scanInsertFailed: 'Could not insert scanned pages.',
} as const satisfies Record<keyof typeof zh, string>
