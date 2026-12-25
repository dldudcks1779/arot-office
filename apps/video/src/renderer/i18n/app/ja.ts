import type { zh } from './zh'

export const ja = {
  appName: '動画',
  untitled: '新しい動画',
  loading: '動画エディターを開いています…',
  failEditor: '動画エディターを起動できませんでした。',
  btnRetry: '再試行',
  menuOpenProject: '動画プロジェクトを開く…',
  menuUpdate: '動画エディターを更新…',
  menuExport: 'MP4 に書き出し…',
  exportFailed: '書き出せませんでした: {error}',
  exporting: '書き出し中… {percent}%',
  exportDone: '{name} として保存しました。',
  exportShow: 'フォルダーで表示',
  btnCancel: 'キャンセル',
  btnClose: '閉じる',
  speechAskTitle: '音声から字幕を作りますか？',
  speechAsk:
    '音声認識モデル（{size} MB）を一度だけダウンロードします。音声はこのパソコンの中だけで処理し、外部には送りません。',
  speechGet: 'ダウンロード',
  speechGetting: '音声認識モデルをダウンロード中… {percent}%',
  speechHearing: '音声を書き起こし中… {percent}%',
  speechNoModel: '音声から字幕を作るには、音声認識モデルのダウンロードが必要です。',
  speechGetFailed:
    '音声認識モデルをダウンロードできませんでした。インターネット接続を確認して、もう一度お試しください。',
  speechFailed: '音声を書き起こせませんでした。もう一度お試しください。',
  speechStopped: '書き起こしを中止しました。',
  speechRemove: '音声認識モデルを削除…',
  speechRemoveAsk:
    '音声認識モデル（{size} MB）を削除しますか？作成済みの字幕はそのまま残ります。次に音声から字幕を作るときに、もう一度ダウンロードします。',
  speechRemoveYes: '削除',
  speechNone: 'ダウンロード済みの音声認識モデルはありません。',
  musicDip: '話す間は音楽を下げる',
  musicNone: 'この動画には、アプリが合わせる音楽がありません。',
  musicNoSpeech: '話し声のあるクリップがないため、音楽を下げる箇所がありません。',
  musicDipFailed: '話す間に音楽を下げられませんでした。{reason}',
  musicStepChanged:
    'その後に動画が変わったため、この操作は元に戻すこともやり直すこともできません。',
} satisfies Record<keyof typeof zh, string>
