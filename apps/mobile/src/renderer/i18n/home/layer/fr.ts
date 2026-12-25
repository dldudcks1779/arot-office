import type { zh } from './zh'

export const fr = {
  homeRunSaveAsReceived: 'Ce fichier a été reçu. L’enregistrement créera un nouveau fichier.',
  homeRunEditorOffTitle: 'L’éditeur {name} est désactivé',
  homeRunEditorOffBody:
    'Activez-le pour ouvrir ce fichier. Vous pourrez le désactiver à nouveau dans les paramètres.',
  homeRunEditorOffConfirm: 'Activer et ouvrir',
  homeRunReceiveTitle: 'Fichiers reçus',
  homeRunReceiveCount: '{count} fichiers',
  homeRunReceiveClose: 'Fermer les fichiers reçus',
  homeRunReceiveOpen: 'Ouvrir',
  homeRunReceivePdfOff: 'Les outils PDF sont désactivés',
  homeRunReceivePdfOn: 'Activer et continuer',
  homeRunNext: 'Suivant',
  homeRunSkip: 'Passer',
  homeHelpAccessTitle: 'Autorisations et accès',
  homeAccessFiles: 'Fichiers',
  homeAccessFilesBody:
    'L’application ouvre uniquement les fichiers que vous choisissez, que vous partagez avec elle ou qui se trouvent dans un dossier lié.',
  homeAccessFolders: 'Dossiers',
  homeAccessFoldersBody: 'L’onglet Dossiers affiche uniquement les dossiers que vous liez.',
  homeAccessCamera: 'Caméra',
  homeAccessCameraAndroid:
    'Lorsque vous numérisez avec [Document], le scanner de Google utilise la caméra sur son propre écran. Lors de la première utilisation de [Livre], GenOffice demande l’autorisation d’accéder à la caméra. Les photos prises ne quittent pas votre appareil.',
  homeAccessCameraIos:
    'La caméra est utilisée lors de la numérisation de documents. iOS peut demander l’autorisation d’accéder à la caméra lors de la première numérisation. Les photos prises ne quittent pas votre appareil.',
  homeAccessCameraBody: 'La caméra est utilisée pour numériser un document.',
  homeAccessInternetBody:
    'L’application se connecte lorsque vous utilisez l’IA ou ouvrez un fichier HTML avec du contenu en ligne. Elle demande aussi à la boutique d’applications si une nouvelle version existe ; vous pouvez le désactiver dans les réglages.',
  homeAccessInternetAndroid:
    'Sur Android, Google peut télécharger des composants de numérisation et de reconnaissance du texte et reçoit des données d’utilisation et de diagnostic. Le contenu numérisé reste sur votre appareil.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Guide de bienvenue',
  homeRunStart: 'Commencer',
  homeRunTipEditButton: 'Pour modifier, touchez [Modifier]',
  homeRunTipFlowView: 'Pour adapter le texte à l’écran, touchez [{view}]',
  homeRunTipFirstEdit:
    'Une copie de récupération est créée automatiquement. L’original est enregistré quand vous touchez [Terminer]',
  homeRunTipFirstKeyboard: 'Changez le style du texte avec [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Ouvrez et modifiez des documents HWP, Word, Excel, PowerPoint, PDF, Markdown et d’autres dans une seule app.',
  homeRunDocsTitle: 'Documents pris en charge',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Lisez-les et modifiez-les directement sur votre téléphone.',
  homeRunDocsPdfTitle: 'PDF : lire, modifier, numériser',
  homeRunDocsPdfBody: 'Ajoutez des notes et des signatures, ou numérisez du papier en PDF.',
  homeRunDocsMoreTitle: 'Markdown, cartes mentales…',
  homeRunDocsMoreBody: 'Le texte, le HTML et les livres numériques (EPUB) s’ouvrent aussi.',
  homeRunEditTitle: 'Modifier et enregistrer',
  homeRunEditTextTitle: 'Texte et mise en forme',
  homeRunEditTextBody:
    'Touchez [Modifier] pour faire des changements, et [Aa] pour la mise en forme.',
  homeRunEditTableTitle: 'Tableaux',
  homeRunEditTableBody:
    'Ajoutez ou supprimez des lignes et des colonnes, fusionnez ou scindez des cellules.',
  homeRunEditSaveTitle: 'Enregistrement',
  homeRunEditSaveBody:
    'Touchez [Terminer] pour enregistrer dans le fichier d’origine. Pendant vos modifications, une copie de récupération est conservée.',
  homeRunFreeTitle: 'Gratuit',
  homeRunFreeAccount: 'Sans compte',
  homeRunFreeAds: 'Sans publicité',
  homeRunFreePayment: 'Sans paiement',
  homeRunFreeBody:
    'Rien n’est à acheter dans l’app. L’IA est désactivée au départ ; si vous l’activez, elle utilise votre propre abonnement ou votre clé.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Tous les documents de l’appareil',
  homeAccessDeviceBody:
    'Si vous l’autorisez, l’app trouve les documents de votre téléphone et les affiche dans l’onglet Dossiers, sous « {section} ». Les fichiers ne sont lus que lorsque vous les ouvrez, et la liste reste sur votre téléphone.',
  homeAccessDeviceNote:
    '[Autoriser] ouvre une page des paramètres Android. Vous pouvez utiliser l’app sans cela.',
  homeAccessDeviceAllow: 'Autoriser',
  homeAccessDeviceGranted: 'Autorisé',
  homeAccessFilesBodyDevice:
    'L’app ouvre les fichiers que vous choisissez, que vous lui partagez ou qui se trouvent dans un dossier lié. Avec l’accès à tous les documents, elle trouve aussi ceux de votre téléphone.',
  homeAccessFoldersBodyDevice:
    'L’onglet Dossiers affiche les dossiers que vous liez et, si vous l’autorisez, « {section} ».',
  homeRunPermTitle: 'Laissez l’app trouver vos documents',
  homeRunPermSub: 'Vous pouvez utiliser l’app sans l’autoriser.',
  homeRunPermOptional: 'Facultatif',
  homeRunPermDeviceBody:
    'Regroupe les HWP, Word, Excel et PDF du téléphone dans « {section} », onglet Dossiers. Rien ne quitte le téléphone.',
  homeRunPermFolderBody: 'Gardez un dossier fréquent dans l’onglet Dossiers.',
  homeRunPermMore:
    'Pour savoir quand la caméra et Internet sont utilisés, allez dans {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
