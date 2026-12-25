import type { zh } from './zh'

export const ja = {
  homeFolderListLabel: 'リンクしたフォルダー',
  homeFolderEmptyTitle: 'まだフォルダーをリンクしていません',
  homeFolderEmptyBody:
    'よく使うフォルダーをリンクすると、その中の文書や写真がここにすぐ表示されます。',
  homeFolderLink: 'フォルダーを追加',
  homeFolderRelink: 'もう一度リンク',
  homeFolderRelinkNamed: '{name}をもう一度リンク',
  homeFolderOk: 'リンク済み',
  homeFolderLostRevoked:
    'このフォルダーへのアクセス許可がなくなりました。もう一度リンクしてください。',
  homeFolderLostMissing:
    'このフォルダーが見つかりません。移動または削除した場合は、もう一度リンクしてください。',
  homeFolderLost: 'フォルダーにアクセスできません。もう一度リンクしてください。',
  homeFolderMenu: '{name}のメニュー',
  homeFolderRemove: '外す',
  homeFolderRemoveTitle: 'フォルダー「{name}」を外しますか？',
  homeFolderRemoveBody:
    'このフォルダー内のファイルの最近・お気に入りの項目 {count} 件も一緒に外れます。ファイル自体は削除されません。',
  homeFolderRemoved: 'フォルダーを外しました。',
  homeFolderBack: '上のフォルダーへ',
  homeFolderPath: '現在のフォルダー',
  homeFolderSubfolder: 'フォルダー',
  homeFolderInsideEmpty: 'このフォルダーには開ける文書や写真がありません。',
  homeDeviceDocsTitle: 'この端末の文書',
  homeDeviceDocsRowMeta: 'スマホにある文書をまとめて表示',
  homeDeviceDocsAskBody:
    'このスマホにある HWP・Word・Excel・PDF などの文書を自動で見つけて、ここにまとめて表示します。',
  homeDeviceDocsAskPrivacy:
    '文書は開いたときだけ読み込み、どこにも送信しません。許可しなくても今までどおり使えます。',
  homeDeviceDocsAllow: '許可する',
  homeDeviceDocsAllowHint:
    '開いた設定画面でこのアプリの「すべてのファイルへのアクセス」をオンにしてから戻ってください。',
  homeDeviceDocsNotGranted: 'まだ許可されていません。必要なときにもう一度タップしてください。',
  homeDeviceDocsBack: 'フォルダ一覧へ',
  homeDeviceDocsLoading: '文書を探しています',
  homeDeviceDocsFailed: '文書の一覧を取得できませんでした。',
  homeDeviceDocsRetry: 'もう一度探す',
  homeDeviceDocsEmpty: 'この端末で開ける文書が見つかりませんでした。',
  homeDeviceDocsSearch: '文書名で検索',
  homeDeviceDocsKinds: '文書の種類',
  homeDeviceDocsKindAll: 'すべて',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'その他',
  homeDeviceDocsCount: '文書 {count} 件',
  homeDeviceDocsNoMatch: '条件に合う文書はありません。',
  homeDeviceDocsMore: 'さらに {count} 件表示',
  homeDeviceDocsOpenFailed:
    '文書を開けませんでした。削除されたか、すべてのファイルへのアクセスがオフになっている可能性があります。',
} as const satisfies Record<keyof typeof zh, string>
