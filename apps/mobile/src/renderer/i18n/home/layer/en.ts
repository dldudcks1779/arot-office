import type { zh } from './zh'

export const en = {
  homeRunSaveAsReceived: 'This is a received file. Saving will create a new file.',
  homeRunEditorOffTitle: 'The {name} editor is turned off',
  homeRunEditorOffBody: 'Turn it on to open this file. You can turn it off again in Settings.',
  homeRunEditorOffConfirm: 'Turn on and open',
  homeRunReceiveTitle: 'Received files',
  homeRunReceiveCount: '{count} files',
  homeRunReceiveClose: 'Close received files',
  homeRunReceiveOpen: 'Open',
  homeRunReceivePdfOff: 'PDF tools are turned off',
  homeRunReceivePdfOn: 'Turn on and continue',
  homeRunNext: 'Next',
  homeRunSkip: 'Skip',
  homeHelpAccessTitle: 'Permissions and access',
  homeAccessFiles: 'Files',
  homeAccessFilesBody:
    'The app opens only files you pick, share with it, or access in a linked folder.',
  homeAccessFolders: 'Folders',
  homeAccessFoldersBody: 'The Folders tab shows only folders you link.',
  homeAccessCamera: 'Camera',
  homeAccessCameraAndroid:
    'When scanning with [Document], Google’s scanner uses the camera on its own screen. GenOffice asks for camera permission the first time you use [Book]. Captured photos never leave your device.',
  homeAccessCameraIos:
    'The camera is used when you scan documents. iOS may ask for camera permission the first time you scan. Captured photos never leave your device.',
  homeAccessCameraBody: 'The camera is used when you scan a document.',
  homeAccessInternetBody:
    'The app connects when you use AI or open HTML with online content. It also asks your app store whether a new version is out; you can turn that off in Settings.',
  homeAccessInternetAndroid:
    'On Android, Google may download scan and text recognition components and receives usage and diagnostic data. Scanned content stays on your device.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Welcome guide',
  homeRunStart: 'Get started',
  homeRunTipEditButton: 'To make changes, tap [Edit]',
  homeRunTipFlowView: 'To fit text to the screen, tap [{view}]',
  homeRunTipFirstEdit:
    'A recovery copy is made automatically. The original is saved when you tap [Done]',
  homeRunTipFirstKeyboard: 'Change the text style with [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Open and edit HWP, Word, Excel, PowerPoint, PDF, Markdown and more in one app.',
  homeRunDocsTitle: 'Documents it opens',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Read and edit them right on your phone.',
  homeRunDocsPdfTitle: 'PDF: view, edit, scan',
  homeRunDocsPdfBody: 'Add notes and signatures, or scan paper into a PDF.',
  homeRunDocsMoreTitle: 'Markdown, mind maps and more',
  homeRunDocsMoreBody: 'Text, HTML and e-books (EPUB) open too.',
  homeRunEditTitle: 'Edit and save',
  homeRunEditTextTitle: 'Text and style',
  homeRunEditTextBody: 'Tap [Edit] to make changes. Change the text style with [Aa].',
  homeRunEditTableTitle: 'Tables',
  homeRunEditTableBody: 'Add or delete rows and columns, merge or split cells.',
  homeRunEditSaveTitle: 'Saving',
  homeRunEditSaveBody:
    'Tap [Done] to save to the original file. While you edit, a recovery copy is kept.',
  homeRunFreeTitle: 'Free to use',
  homeRunFreeAccount: 'No account',
  homeRunFreeAds: 'No ads',
  homeRunFreePayment: 'No payments',
  homeRunFreeBody:
    'There is nothing to buy in the app. AI is off at first; if you turn it on, it runs on your own subscription or key.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'All documents on the device',
  homeAccessDeviceBody:
    'If you allow it, the app finds documents on your phone and lists them on the Folders tab under "{section}". Files are read only when you open them, and the list stays on your phone.',
  homeAccessDeviceNote: '[Allow] opens an Android settings page. You can use the app without it.',
  homeAccessDeviceAllow: 'Allow',
  homeAccessDeviceGranted: 'Allowed',
  homeAccessFilesBodyDevice:
    'The app opens files you pick, share with it, or keep in a linked folder. With access to all documents, it also finds documents on your phone.',
  homeAccessFoldersBodyDevice:
    'The Folders tab shows folders you link and, if you allow it, "{section}".',
  homeRunPermTitle: 'Let the app find your documents',
  homeRunPermSub: 'You can use the app without allowing this.',
  homeRunPermOptional: 'Optional',
  homeRunPermDeviceBody:
    'Gathers HWP, Word, Excel and PDF files from your phone in "{section}" on the Folders tab. Nothing leaves your phone.',
  homeRunPermFolderBody: 'Keep a folder you use often on the Folders tab.',
  homeRunPermMore:
    'To see when the camera and internet are used, go to {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
