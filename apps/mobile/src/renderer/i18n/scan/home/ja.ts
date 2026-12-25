import type { zh } from './zh'

export const ja = {
  scanHomeActionDocument: '文書',
  scanHomeActionBook: '書籍',
  scanHomeActionPhotos: '写真から取り込む',
  scanHomeDraftsHeading: '作成中のスキャン',
  scanHomeDraftPages: '{n}ページ',
  scanHomeDraftExported: '書き出し済み',
  scanHomeDraftMenu: '{name} のメニュー',
  scanHomeDraftDelete: '削除',
  scanHomeDraftDeleteConfirm: '「{name}」を完全に削除しますか？元に戻せません。',
  scanHomeDraftDeletedToast: 'スキャンを削除しました。',
  scanHomeEmptyTitle: '作成中のスキャンはありません。',
  scanHomeEmptyBody: '上から文書をスキャンするか写真を取り込むと、ここに残ります。',
  scanHomeMlKitDeclinedHint:
    'Google スキャナーの案内を辞退したため、文書は写真取り込みになり、文字認識はオフになります。',
  scanStorageTitle: '作成中のスキャン',
  scanStorageSummary: '{count}件 · {size}',
  scanStorageDeleteAll: 'すべて削除',
  scanStorageDeleteAllAria: '作成中のスキャンをすべて削除',
  scanStorageDeleteAllTitle: '作成中のスキャンをすべて削除しますか？',
  scanStorageDeleteAllBody:
    '保存されているスキャン {count}件（{size}）を完全に削除します。元に戻せません。',
  scanShortcutDisabledToast: '書類スキャンを使うには、設定で PDF ツールをオンにしてください。',
  scanHomeDraftDeleteBusy: '開いているか撮影中のスキャン束は削除できません。',
  scanStorageDeleteAllPartial: '{size} を解放しました。使用中の {remaining} 件は残しました。',
  scanStorageDeleteAllBusy: '使用中のスキャン束 {remaining} 件は削除できません。',
} as const satisfies Record<keyof typeof zh, string>
