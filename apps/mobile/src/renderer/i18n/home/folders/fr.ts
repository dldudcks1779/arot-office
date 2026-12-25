import type { zh } from './zh'

export const fr = {
  homeFolderListLabel: 'Dossiers liés',
  homeFolderEmptyTitle: 'Aucun dossier lié pour l’instant',
  homeFolderEmptyBody:
    'Liez un dossier que vous utilisez souvent : ses documents et ses images s’afficheront ici.',
  homeFolderLink: 'Ajouter un dossier',
  homeFolderRelink: 'Lier à nouveau',
  homeFolderRelinkNamed: 'Lier {name} à nouveau',
  homeFolderOk: 'Lié',
  homeFolderLostRevoked: "L'autorisation d'accès à ce dossier a été perdue. Liez-le à nouveau.",
  homeFolderLostMissing:
    "Ce dossier est introuvable. Si vous l'avez déplacé ou supprimé, liez-le à nouveau.",
  homeFolderLost: 'Le dossier est inaccessible. Liez-le à nouveau.',
  homeFolderMenu: 'Menu de {name}',
  homeFolderRemove: 'Retirer',
  homeFolderRemoveTitle: 'Retirer le dossier « {name} » ?',
  homeFolderRemoveBody:
    'Les {count} entrées récentes et favorites des fichiers de ce dossier seront aussi retirées. Les fichiers eux-mêmes restent en place.',
  homeFolderRemoved: 'Dossier retiré.',
  homeFolderBack: 'Dossier parent',
  homeFolderPath: 'Dossier actuel',
  homeFolderSubfolder: 'Dossier',
  homeFolderInsideEmpty: 'Ce dossier ne contient aucun document ni image à ouvrir.',
  homeDeviceDocsTitle: "Documents de l'appareil",
  homeDeviceDocsRowMeta: 'Tous les documents du téléphone, en une liste',
  homeDeviceDocsAskBody:
    'Trouve automatiquement les documents HWP, Word, Excel, PDF et autres sur ce téléphone et les rassemble ici.',
  homeDeviceDocsAskPrivacy:
    "Un document n'est lu que lorsque vous l'ouvrez, et rien n'est envoyé nulle part. Tout fonctionne aussi sans cette autorisation.",
  homeDeviceDocsAllow: 'Autoriser',
  homeDeviceDocsAllowHint:
    "Dans la page de réglages qui s'ouvre, activez l'accès à tous les fichiers pour cette app, puis revenez.",
  homeDeviceDocsNotGranted: 'Pas encore autorisé. Touchez de nouveau quand vous en aurez besoin.',
  homeDeviceDocsBack: 'Retour aux dossiers',
  homeDeviceDocsLoading: 'Recherche des documents',
  homeDeviceDocsFailed: "Impossible d'obtenir la liste des documents.",
  homeDeviceDocsRetry: 'Chercher à nouveau',
  homeDeviceDocsEmpty: "Aucun document ouvrable n'a été trouvé sur cet appareil.",
  homeDeviceDocsSearch: 'Rechercher par nom de document',
  homeDeviceDocsKinds: 'Type de document',
  homeDeviceDocsKindAll: 'Tout',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Autres',
  homeDeviceDocsCount: '{count} documents',
  homeDeviceDocsNoMatch: 'Aucun document ne correspond.',
  homeDeviceDocsMore: 'Afficher {count} de plus',
  homeDeviceDocsOpenFailed:
    "Impossible d'ouvrir le document. Il a peut-être été supprimé, ou l'accès à tous les fichiers est désactivé.",
} as const satisfies Record<keyof typeof zh, string>
