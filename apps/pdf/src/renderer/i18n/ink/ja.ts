import type { zh } from './zh'

export const ja = {
  inkPen: 'ペン',
  inkPenHint:
    'ペンで書きます。▾ で万年筆・ボールペン、太さ、色を選びます。万年筆はペンタブレットの筆圧で太さが変わります',
  inkPenMenu: 'ペンの種類・太さ・色',
  inkFountain: '万年筆',
  inkBallpoint: 'ボールペン',
  inkKind: '種類',
  inkWidth: '太さ',
  inkColor: '色',
  inkHighlighter: '手書き蛍光ペン',
  inkHighlighterHint:
    '文字に吸着しない半透明の線を手で引きます。最後に少し止めるとまっすぐな線になります。右クリックで色と太さを選びます',
  inkTextBox: '注釈テキストボックス',
  inkTextBoxHint:
    '文字を注釈テキストボックスとして追加します。他の PDF アプリでも注釈として表示され、文書の文字は変わりません',
  inkEraser: '消しゴム',
  inkEraserHint:
    '消しゴム — 保存済みのペン書き・図形・蛍光ペンも消します。署名とメモ付きの蛍光ペンは消しません',
  inkTextPlaceholder: 'テキストを入力',
  inkTextDone: '完了',
  inkTextBold: '太字',
  inkTextFont: 'フォント',
  inkTextSize: '文字サイズ',
  inkTextColor: '文字色',
  inkSelectSaved: 'クリックして選択',
  inkTextUndrawable:
    'このフォントにない文字があります。別のフォントを選ぶか、その文字を削除してください。',
  inkRedrawOthers: '他のアプリで書いた手書きは見た目が少し変わります。',
  inkMemoSkip: 'メモ付きの蛍光ペンはクリックして削除してください。',
  inkLocked: 'ロックされた注釈のため変更できません。',
  inkRepliedWhole: '返信のある手書きは丸ごと削除されます。',
  inkRewriteSkipped: '{pages} ページのペン書きの変更を保存できず、元のままにしました',
  inkTextBoxSkipped: '{pages} ページの注釈テキストボックスを保存できませんでした',
  inkMarginSkipped: '{pages} ページの余白の変更を保存できませんでした',
  inkMoveSkipped: '{pages} ページの注釈の移動を保存できませんでした',
  inkTextEdit: 'テキストを編集',
  inkTextBoxReplied:
    '返信のあるテキストボックスは文字や書式を変更できません。移動か削除のみできます。',
  inkTextBoxTarget: 'クリックで選択・ドラッグで移動・ダブルクリックで文字を編集',
  inkTextBoxResize: 'ドラッグしてボックスの幅を変更',
  inkColorBlack: '黒',
  inkColorBlue: '青',
  inkColorRed: '赤',
  inkColorGreen: '緑',
  inkColorYellow: '黄',
  inkColorPink: 'ピンク',
  inkColorOrange: 'オレンジ',
  inkEngineLoading: '手書きツールを準備しています。しばらくしてからもう一度お試しください。',
} satisfies Record<keyof typeof zh, string>
