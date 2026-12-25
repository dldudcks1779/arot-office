import type { zh } from './zh'

export const ja = {
  sectionDesc:
    'オフにしたエディターは新規作成の一覧から消え、その形式のファイルを開くときにオンにするか確認します。開いている文書は閉じません。',
  aiOffKeeps:
    'AI をオフにしても、ログイン・キー・スキル・設定は削除されず、オンに戻すとそのまま使えます。ターミナルコマンドと MCP は AI がオフでもそのまま動作します。',
  aiOffAsk: '実行中の AI 処理が {count} 件あります。停止して AI をオフにしますか？',
  aiOffStop: '停止してオフにする',
  aiOffCancel: 'キャンセル',
  saveFailed: '変更できませんでした。もう一度お試しください。',
  videoName: '動画エディター',
  videoNone:
    '動画を切り取り、字幕を付けて MP4 で保存します。必要なときだけ追加してください（約 {size} MB をダウンロード）。',
  videoOutdated:
    'このバージョン用のファイルを再度ダウンロードする必要があります（約 {size} MB）。作成した動画は残ります。',
  videoAdd: '追加',
  videoAddFile: 'ファイルから追加…',
  videoUpdate: '更新',
  videoGetting: 'ダウンロード中 {percent}%',
  videoUnpacking: 'インストール中 {percent}%',
  videoReady: '追加しました。タブバーの + から新しい動画を作成できます（{size} MB 使用）。',
  videoRemove: '削除',
  videoRemoving: '削除中…',
  videoRemoveAsk: '動画エディターを削除しますか？作成した動画は残ります。',
  videoFailedDownload:
    'ダウンロードできませんでした。インターネット接続を確認して、もう一度お試しください。',
  videoFailedFile: 'このバージョン用のファイルではありません。',
  videoFailedDisk: '保存できませんでした。ディスクの空き容量を確認してください。',
  videoFailedOpen: '開いている動画タブをすべて閉じてから削除してください。',
  videoFailedRemove: '一部のファイルを削除できませんでした。アプリを再起動してからお試しください。',
} satisfies Record<keyof typeof zh, string>
