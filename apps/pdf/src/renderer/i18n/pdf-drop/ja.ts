import type { zh } from './zh'

export const ja = {
  pdfDropPagesAdded: '{n} ページを挿入してファイルに保存しました',
  pdfDropSkipped: '挿入できなかったファイル {n} 件',
  pdfDropNone: 'ドロップしたファイルに、挿入できる PDF や画像がありません。',
  pdfDropPwBody:
    '「{name}」はパスワードで保護されています。ページを挿入するにはパスワードを入力してください。',
  pdfDropPwSubmit: '挿入',
} satisfies Record<keyof typeof zh, string>
