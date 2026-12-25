import type { zh } from './zh'

export const en = {
  homeFolderListLabel: 'Linked folders',
  homeFolderEmptyTitle: 'No folders linked yet',
  homeFolderEmptyBody:
    'Link a folder you use often and its documents and pictures show up right here.',
  homeFolderLink: 'Add folder',
  homeFolderRelink: 'Link again',
  homeFolderRelinkNamed: 'Link {name} again',
  homeFolderOk: 'Linked',
  homeFolderLostRevoked: 'Permission for this folder was lost. Link it again.',
  homeFolderLostMissing: "This folder can't be found. If you moved or deleted it, link it again.",
  homeFolderLost: "The folder can't be reached. Link it again.",
  homeFolderMenu: 'Menu for {name}',
  homeFolderRemove: 'Remove',
  homeFolderRemoveTitle: 'Remove the folder "{name}"?',
  homeFolderRemoveBody:
    'The {count} recent and favorite entries for files in this folder will be removed too. The files themselves stay.',
  homeFolderRemoved: 'Folder removed.',
  homeFolderBack: 'Up one folder',
  homeFolderPath: 'Current folder',
  homeFolderSubfolder: 'Folder',
  homeFolderInsideEmpty: 'This folder has no documents or pictures to open.',
  homeDeviceDocsTitle: 'Documents on this device',
  homeDeviceDocsRowMeta: 'Every document on your phone, in one list',
  homeDeviceDocsAskBody:
    'Finds HWP, Word, Excel, PDF and other documents on this phone automatically and lists them here.',
  homeDeviceDocsAskPrivacy:
    "A document is read only when you open it, and nothing is sent anywhere. Everything keeps working if you don't allow this.",
  homeDeviceDocsAllow: 'Allow',
  homeDeviceDocsAllowHint:
    'In the settings page that opens, turn on all files access for this app, then come back.',
  homeDeviceDocsNotGranted: 'Not allowed yet. Tap again whenever you need it.',
  homeDeviceDocsBack: 'Back to folders',
  homeDeviceDocsLoading: 'Looking for documents',
  homeDeviceDocsFailed: "Couldn't get the document list.",
  homeDeviceDocsRetry: 'Search again',
  homeDeviceDocsEmpty: 'No documents this app can open were found on this device.',
  homeDeviceDocsSearch: 'Search by document name',
  homeDeviceDocsKinds: 'Document type',
  homeDeviceDocsKindAll: 'All',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Other',
  homeDeviceDocsCount: '{count} documents',
  homeDeviceDocsNoMatch: 'No documents match.',
  homeDeviceDocsMore: 'Show {count} more',
  homeDeviceDocsOpenFailed:
    "Couldn't open the document. It may have been deleted, or all files access may be off.",
} as const satisfies Record<keyof typeof zh, string>
