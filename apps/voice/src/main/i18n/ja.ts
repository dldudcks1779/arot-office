import type { zh } from './zh'

export const ja = {
  recordingName: '録音 {when}',
  noteFiles: '録音ノート',
  dlgSaveTitle: '録音ノートを保存',
  dlgPickModel: '音声認識モデルのファイルを選ぶ',
  modelFiles: '音声認識モデル',
  dlgOpenSound: '音声ファイルを開く',
  soundFiles: '音声ファイル',
  allFiles: 'すべてのファイル',

  dlgMakeTitle: '文書を作成',
  filesHwp: 'HWP 文書',
  filesWord: 'Word 文書',
  filesExcel: 'Excel ブック',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'テキスト',
  filesSubtitles: '字幕',
  replaceMsg: '「{name}」はすでにあります。置き換えますか？',
  replaceDetail: '今のファイルの内容は失われます。',
  openNow: 'そのファイルは今開いています。別の名前を選んでください。',
  failMake: '作成できませんでした。ノートはそのままです。別の名前か別の場所でお試しください。',

  btnSave: '保存',
  btnDontSave: '保存しない',
  btnCancel: 'キャンセル',
  btnLater: '後で',
  btnDiscard: '破棄',
  btnDelete: '削除',
  btnReplace: '置き換え',
  btnKeepRecording: '録音を続ける',
  btnFinishAndClose: '録音を終了して閉じる',
  btnSaveAs: '別の名前で保存',
  btnTryAgain: 'もう一度試す',
  btnOk: 'OK',

  closeUnsavedMsg: '「{name}」の変更を保存しますか？',
  closeUnsavedDetail: '保存しないと、修正した内容は失われます。文字起こしした文章は残ります。',

  recordingMsg: '録音中です。',
  recordingTabDetail: '録音を続けると、タブだけが閉じます。「録音中」ボタンで戻れます。',
  recordingHideDetail:
    '録音を続けると、ウィンドウだけが隠れます。時計の横のアイコンを押すと戻ります。',
  recordingMinimizeDetail: '録音を続けると、ウィンドウを最小化します。',

  noAnswerMsg:
    '録音プログラムが応答しないため、まだ終了していません。ここまでの音声はこのコンピューターに残っています。少し待ってからもう一度お試しください。',
  endedUnsettledMsg:
    '録音は終了しました。音声はこのコンピューターの保存していない録音の一覧にあります。',

  settleMsg: '録音を保存しますか？',
  settleDetail: '［後で］を選ぶと、このコンピューターの保存していない録音の一覧に残ります。',
  discardMsg: 'この録音を破棄しますか？',
  discardDetail: '音声を削除します。元に戻せません。',
  discardAddedDetail: '今追加した録音だけを削除します。元のノートは残ります。元に戻せません。',

  deleteMsg: 'この録音を削除しますか？',
  deleteWithAddedDetail: '続けて録音した分もすべて削除します。元に戻せません。',
  deleteChangesMsg: '修正した内容も失われます。',
  deleteChangesDetail:
    '録音を追加したノートを読み取れず、保存していない修正をノートに戻せませんでした。それでも削除しますか？',
  deleteRefusedMsg: 'タブで開いているか、まだ確認中のため、削除しませんでした。',

  changedMsg: 'このノートは別の場所で変更されました。',
  changedDetail:
    '両方の内容を残すため、今見えている内容を別の名前で保存します。元のファイルはそのままです。',
  goneMsg: 'このノートのファイルがなくなりました。',
  goneDetail:
    '移動または削除された可能性があります。今見えている内容を別の名前で保存してください。',
  notReplacedMsg:
    'ここではファイルを安全に置き換えられません。元のファイルはそのままです。別の名前か別の場所に保存してください。',
  inUseMsg: 'ほかのプログラムがこのファイルを使っているため、保存できませんでした。',
  inUseDetail:
    'そのプログラムでファイルを閉じるか、少し待ってからもう一度お試しください。元のファイルはそのままです。',
  openElsewhere: 'そのファイルは別のタブで開いています。別の名前を選んでください。',

  updateHeldMsg: '録音が終わると、GenOffice が更新をインストールします。',

  failNotANote: '録音ノートのファイルではありません。',
  failTooLarge: '録音ノートが大きすぎて開けません。',
  failUnreadable: 'ファイルを読み込めません。',
  failGone: 'この録音はもうありません。',
  failNoRecorder:
    '録音ノートに必要な GenOffice の部品がありません。GenOffice を再インストールしてください。',
  failSave: 'ノートを保存できませんでした。録音はこのコンピューターに残っています。',
  failNoSpace: 'ディスクがいっぱいです。録音はこのコンピューターに残っています。',
  failDeleteSound: '音声を削除できませんでした。',

  trayRecording: '録音中',
  trayPaused: '録音を一時停止中',
  trayOpen: '録音を表示',
} satisfies Record<keyof typeof zh, string>
