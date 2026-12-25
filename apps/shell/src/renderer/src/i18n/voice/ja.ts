import type { zh } from './zh'

export const ja = {
  recording: '録音中',
  paused: '一時停止中',
  showRecording: '録音の画面へ移動',
  unsavedTitle: '保存していない録音',
  recordedOn: '{when} に録音',
  addedTo: '{name} に続けて録音',
  unread: '読み取れない音声あり',
  endedDisk: '空き容量がなくなり、録音を終了しました',
  endedAppAbsent: 'アプリが閉じていたため、録音を終了しました',
  endedSystem: 'PC の終了またはサインアウトのため、録音を終了しました',
  endedBroken: '録音が途切れました',
  checking: '確認しています',
  open: '開く',
  delete: '削除',
  openOne: '{name} を開く',
  deleteOne: '{name} を削除',
  models: '文字起こしモデル',
  modelsDesc:
    '録音を文字にするモデルが、このコンピューターで {size} を使っています。削除すると、次に必要になったときにもう一度ダウンロードします。',
  modelsDelete: 'モデルを削除',
  modelsConfirm:
    '文字起こしモデルを削除しますか？文字にしている途中なら止まります。録音と文章は残ります。',
  modelsFailed: 'モデルを削除できませんでした。',
} satisfies Record<keyof typeof zh, string>
