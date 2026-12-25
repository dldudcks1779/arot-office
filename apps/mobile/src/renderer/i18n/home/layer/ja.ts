import type { zh } from './zh'

export const ja = {
  homeRunSaveAsReceived: '受け取ったファイルなので、保存すると新しいファイルになります。',
  homeRunEditorOffTitle: '{name}エディターがオフになっています',
  homeRunEditorOffBody: 'オンにするとこのファイルを開けます。設定からいつでもオフに戻せます。',
  homeRunEditorOffConfirm: 'オンにして開く',
  homeRunReceiveTitle: '受け取ったファイル',
  homeRunReceiveCount: '{count} 個のファイル',
  homeRunReceiveClose: '受け取ったファイルを閉じる',
  homeRunReceiveOpen: '開く',
  homeRunReceivePdfOff: 'PDF ツールがオフになっています',
  homeRunReceivePdfOn: 'オンにして続ける',
  homeRunNext: '次へ',
  homeRunSkip: 'スキップ',
  homeHelpAccessTitle: '権限とアクセス',
  homeAccessFiles: 'ファイル',
  homeAccessFilesBody:
    '選んだファイル、アプリに共有したファイル、または連携したフォルダー内のファイルだけを開きます。',
  homeAccessFolders: 'フォルダー',
  homeAccessFoldersBody: '「フォルダー」タブには連携したフォルダーだけが表示されます。',
  homeAccessCamera: 'カメラ',
  homeAccessCameraAndroid:
    '[文書]で撮影するときは、Google のスキャナーが専用画面でカメラを使います。[書籍]を初めて使うときに GenOffice がカメラの権限を求めます。撮影した写真は端末の外に送信されません。',
  homeAccessCameraIos:
    '書類をスキャンするときにカメラを使います。初回のスキャン時に、iOS がカメラの許可を求める場合があります。撮影した写真は端末の外に送信されません。',
  homeAccessCameraBody: '書類をスキャンするときにカメラを使います。',
  homeAccessInternetBody:
    'AI を使うときやオンラインの素材を含む HTML を開くときに通信します。新しいバージョンがあるかもアプリストアに確認します（設定でオフにできます）。',
  homeAccessInternetAndroid:
    'Android では、Google がスキャンや文字認識の機能をダウンロードする場合があり、利用状況と診断データを受け取ります。スキャンした内容は端末に残ります。',
  homeAccessInternet: 'インターネット',
  homeRunGuideLabel: 'はじめてのご案内',
  homeRunStart: 'はじめる',
  homeRunTipEditButton: '変更するには [編集] をタップ',
  homeRunTipFlowView: '画面幅に合わせて読むには [{view}] をタップ',
  homeRunTipFirstEdit:
    '復元用のコピーを自動で作ります。元のファイルは [完了] をタップしたときに保存されます',
  homeRunTipFirstKeyboard: '[Aa] で文字の書式を変更できます',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'HWP・Word・Excel・PowerPoint・PDF・Markdown などのドキュメントを 1 つのアプリで開いて編集できます。',
  homeRunDocsTitle: '開けるドキュメント',
  homeRunDocsOfficeTitle: 'HWP・Word・Excel・PowerPoint',
  homeRunDocsOfficeBody: 'スマートフォンでそのまま読んで編集できます。',
  homeRunDocsPdfTitle: 'PDF の表示・編集・スキャン',
  homeRunDocsPdfBody: 'メモや署名を入れたり、紙の書類を撮って PDF にしたりできます。',
  homeRunDocsMoreTitle: 'Markdown・マインドマップなど',
  homeRunDocsMoreBody: 'テキスト・HTML・電子書籍（EPUB）も開けます。',
  homeRunEditTitle: '編集して保存',
  homeRunEditTextTitle: '文字と書式',
  homeRunEditTextBody: '[編集] をタップして変更し、[Aa] で文字の書式を変えます。',
  homeRunEditTableTitle: '表',
  homeRunEditTableBody: '行や列の追加・削除、セルの結合・分割ができます。',
  homeRunEditSaveTitle: '保存',
  homeRunEditSaveBody:
    '[完了] をタップすると元のファイルに保存します。編集中は復元用のコピーを別に残します。',
  homeRunFreeTitle: '無料で使えます',
  homeRunFreeAccount: 'アカウント不要',
  homeRunFreeAds: '広告なし',
  homeRunFreePayment: '支払いなし',
  homeRunFreeBody:
    'アプリ内で購入するものはありません。AI は最初はオフで、オンにするとご自身のサブスクリプションやキーで動きます。',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'デバイス内のすべてのドキュメント',
  homeAccessDeviceBody:
    '許可すると、スマートフォン内のドキュメントを自動で探し、「フォルダー」タブの「{section}」に表示します。ファイルは開いたときだけ読み取り、見つけた一覧はデバイスの外に送りません。',
  homeAccessDeviceNote:
    '[許可] をタップすると Android の設定画面が開きます。許可しなくてもアプリは使えます。',
  homeAccessDeviceAllow: '許可',
  homeAccessDeviceGranted: '許可済み',
  homeAccessFilesBodyDevice:
    '選んだファイル、ほかのアプリから受け取ったファイル、連携したフォルダー内のファイルを開きます。すべてのドキュメントへのアクセスを許可すると、スマートフォン内のドキュメントも探します。',
  homeAccessFoldersBodyDevice:
    '「フォルダー」タブには連携したフォルダーが表示され、許可した場合は「{section}」も表示されます。',
  homeRunPermTitle: 'ドキュメントを探せるようにしましょう',
  homeRunPermSub: '許可しなくてもアプリは使えます。',
  homeRunPermOptional: '任意',
  homeRunPermDeviceBody:
    'スマートフォン内の HWP・Word・Excel・PDF を「フォルダー」タブの「{section}」にまとめます。外部には送りません。',
  homeRunPermFolderBody: 'よく使うフォルダーを「フォルダー」タブに置いてすぐ開けます。',
  homeRunPermMore:
    'カメラやインターネットを使う場面は、{settings} > {help} > [{access}] で確認できます。',
} as const satisfies Record<keyof typeof zh, string>
