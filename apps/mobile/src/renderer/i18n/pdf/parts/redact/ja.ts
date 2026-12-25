import type { zh } from './zh'

export const ja = {
  pdfRedactTitle: '墨消し',
  pdfRedactModeGroup: '墨消し方法',
  pdfRedactModeText: '文字',
  pdfRedactModeRect: '範囲指定',
  pdfRedactModeFind: '検索',
  pdfRedactCount: '{count}件マーク',
  pdfRedactCountEmpty: 'マークなし',
  pdfRedactClearAll: 'すべて解除',
  pdfRedactApply: '適用',
  pdfRedactClose: '墨消しを閉じる',
  pdfRedactMarkAction: '墨消しマーク',
  pdfRedactDeleteMark: 'マーク削除',
  pdfRedactMarkLabel: '墨消しマーク {index}',
  pdfRedactResizeCorner: '墨消し範囲のサイズ変更',
  pdfRedactTooSmall: 'もう少し大きな範囲を指定してください。',
  pdfRedactNoTextOnPage: 'このページには選択できる文字がありません。範囲指定で墨消ししてください。',
  pdfRedactCapReached:
    '一度に適用できるのは最大500件です。最初の500件を適用してから残りを続けてください。',
  pdfRedactStructureBlocked:
    '未適用の墨消しマークがある間はページ構成を変更できません。適用または解除してから行ってください。',
  pdfRedactFindTitle: '検索して一括墨消し',
  pdfRedactFindPlaceholder: '墨消しする文字を入力',
  pdfRedactFindRun: '検索',
  pdfRedactFindMatchCase: '大文字と小文字を区別',
  pdfRedactFindWholeWord: '単語単位',
  pdfRedactFindScanning: '文書を検索中…（{scanned}/{total}ページ）',
  pdfRedactFindStop: '停止',
  pdfRedactFindEmptyQuery: '文書全体から検索する文字を入力してください。',
  pdfRedactFindNoHits: '一致する文字が見つかりませんでした。',
  pdfRedactFindNoTextLayer:
    'この文書には文字情報がないため検索できません。範囲指定で墨消ししてください。',
  pdfRedactFindSwitchRect: '範囲指定で墨消し',
  pdfRedactFindPageHeader: '{page}ページ',
  pdfRedactFindSelectAll: 'すべて選択',
  pdfRedactFindMarkSelected: '選択した{count}件をマーク',
  pdfRedactFindMarkAll: 'すべてマーク（{count}件）',
  pdfRedactSaveFirstTitle: '他の編集を先に保存しますか？',
  pdfRedactSaveFirstBody: '墨消しを適用する前に、他の未保存の編集を保存する必要があります。',
  pdfRedactSaveFirstConfirm: '先に保存して続行',
  pdfRedactConfirmTitle: '墨消しを適用',
  pdfRedactConfirmSummary: '{pages}ページの{count}か所の内容を完全に削除します。',
  pdfRedactConfirmIrreversible:
    '適用すると、指定範囲の文字・画像・注釈がファイルから完全に削除され、元に戻せません。',
  pdfRedactConfirmResidualGeneral:
    '文書のタイトルや作成者などのプロパティ、しおり、添付ファイルの文字は範囲墨消しでは削除されません。',
  pdfRedactConfirmResidualFound: '注意：{channels}に「{term}」が残っています。',
  pdfRedactConfirmAttachments:
    'この文書には添付ファイルが{count}件含まれており、範囲墨消しでは削除されません。',
  pdfRedactConfirmSaveNew:
    '元のファイルはそのまま残し、新しいファイル（{name}）として保存して開きます。',
  pdfRedactConfirmSaveInPlace: 'この墨消しコピーに直接反映します。適用後は元に戻せません。',
  pdfRedactConfirmApply: '墨消しを適用',
  pdfRedactChannelTitle: '文書タイトル',
  pdfRedactChannelAuthor: '作成者',
  pdfRedactChannelSubject: '件名',
  pdfRedactChannelKeywords: 'キーワード',
  pdfRedactChannelCreator: '作成アプリ',
  pdfRedactChannelProducer: '生成ツール',
  pdfRedactChannelXmp: 'XMPメタデータ',
  pdfRedactChannelOutline: 'しおり',
  pdfRedactProgressTitle: '墨消しを適用中',
  pdfRedactStageChecking: 'ファイルを確認中…',
  pdfRedactStageApplying: '内容を完全削除中…',
  pdfRedactStageSaving: '保存中…',
  pdfRedactAppliedNew: '墨消しを適用して新しいファイルに保存しました。',
  pdfRedactAppliedCopy: '墨消しをこのコピーに反映しました。',
  pdfRedactErrFormField:
    'フォーム入力欄の上は墨消しできません。[⋯] › 名前を付けて保存 ›「ページに統合」でコピーを作成してから墨消ししてください。',
  pdfRedactErrSharedImage: '複数箇所で共有されている画像は安全のため墨消しできません。',
  pdfRedactErrFormXObject:
    '特殊な画像グループ内の内容は安全に削除できないため墨消しを中止しました。',
  pdfRedactErrOom:
    '端末のメモリ不足で処理できませんでした。他のアプリを閉じるか、範囲を分けて再試行してください。',
  pdfRedactErrFailed: '墨消しを適用できませんでした。元のファイルとマークはそのまま残っています。',
  pdfRedactLeaveTitle: 'マークを破棄して終了しますか？',
  pdfRedactLeaveBody:
    '未適用の墨消しマークが{count}件あります。適用せずに終了すると元の内容が残ります。',
  pdfRedactLeaveContinue: 'マークを続ける',
  pdfRedactLeaveDiscard: '破棄して終了',
  pdfRedactErrSameTarget: '元のファイルは上書きできません。別のファイル名で保存してください。',
  pdfRedactSaveStructureFirst:
    '未保存のページ構成の変更があります。先に保存してから完全墨消しを開始してください。',
  pdfRedactMarksClearedAfterStructureSave:
    'ページ構成が変更されたため、以前の墨消しマークをクリアしました。新しいページで再度指定してください。',
  pdfRedactFindSkipped:
    '自動で範囲を取得できなかった {count} 件を一覧から除外しました。枠で直接墨消ししてください。',
  pdfRedactPostCheckResidual:
    '注意: 適用後のページに墨消し対象の文字（「{terms}」）がまだ残っています。枠で確認・墨消ししてください。',
} as const satisfies Record<keyof typeof zh, string>
