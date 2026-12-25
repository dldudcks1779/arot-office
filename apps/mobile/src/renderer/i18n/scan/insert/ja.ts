import type { zh } from './zh'

export const ja = {
  scanInsertEntry: 'スキャンして挿入',
  scanInsertTitle: 'スキャンして挿入',
  scanInsertStartHint:
    'スキャンしたページはこの PDF に直接挿入され、閉じると一時スキャンは削除されます。',
  scanInsertAction: '挿入',
  scanInsertPageSizeHint:
    '挿入するページは前のページ（先頭の場合は次のページ）のサイズに合わせます。',
  scanInsertSheetCount: 'スキャンした {n} ページを挿入します。',
  scanInsertPreparing: 'スキャンしたページを準備しています…',
  scanInsertFailed: 'スキャンしたページを挿入できませんでした。',
} as const satisfies Record<keyof typeof zh, string>
