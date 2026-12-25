import type { zh } from './zh'

export const fr = {
  pdfRedactTitle: 'Biffure définitive',
  pdfRedactModeGroup: 'Mode de biffure',
  pdfRedactModeText: 'Texte',
  pdfRedactModeRect: 'Zone',
  pdfRedactModeFind: 'Rechercher',
  pdfRedactCount: '{count} marqué(s)',
  pdfRedactCountEmpty: 'Aucune marque',
  pdfRedactClearAll: 'Tout effacer',
  pdfRedactApply: 'Appliquer',
  pdfRedactClose: 'Fermer la biffure',
  pdfRedactMarkAction: 'Marquer à biffer',
  pdfRedactDeleteMark: 'Supprimer la marque',
  pdfRedactMarkLabel: 'Marque de biffure {index}',
  pdfRedactResizeCorner: 'Redimensionner la zone',
  pdfRedactTooSmall: 'Tracez une zone légèrement plus grande.',
  pdfRedactNoTextOnPage:
    'Cette page ne contient pas de texte sélectionnable. Tracez une zone à la place.',
  pdfRedactCapReached:
    'Maximum 500 zones à la fois. Appliquez les 500 premières puis continuez avec le reste.',
  pdfRedactStructureBlocked:
    'Impossible de modifier la structure des pages tant que des marques de biffure sont en attente.',
  pdfRedactFindTitle: 'Rechercher et biffer',
  pdfRedactFindPlaceholder: 'Saisir le texte à biffer',
  pdfRedactFindRun: 'Rechercher',
  pdfRedactFindMatchCase: 'Respecter la casse',
  pdfRedactFindWholeWord: 'Mot entier',
  pdfRedactFindScanning: 'Recherche en cours… ({scanned}/{total})',
  pdfRedactFindStop: 'Arrêter',
  pdfRedactFindEmptyQuery: 'Saisissez un texte à rechercher dans tout le document.',
  pdfRedactFindNoHits: 'Aucun texte correspondant trouvé.',
  pdfRedactFindNoTextLayer:
    'Ce document ne contient pas de couche texte. Tracez des zones directement.',
  pdfRedactFindSwitchRect: 'Biffer par zone',
  pdfRedactFindPageHeader: 'Page {page}',
  pdfRedactFindSelectAll: 'Tout sélectionner',
  pdfRedactFindMarkSelected: 'Marquer {count} sélectionné(s)',
  pdfRedactFindMarkAll: 'Tout marquer ({count})',
  pdfRedactSaveFirstTitle: 'Enregistrer les autres modifications ?',
  pdfRedactSaveFirstBody:
    'Enregistrez d’abord vos autres modifications en attente avant d’appliquer la biffure définitive.',
  pdfRedactSaveFirstConfirm: 'Enregistrer et continuer',
  pdfRedactConfirmTitle: 'Appliquer la biffure définitive',
  pdfRedactConfirmSummary: 'Supprimer définitivement {count} zone(s) sur {pages} page(s).',
  pdfRedactConfirmIrreversible:
    'Une fois appliquée, les textes, images et annotations des zones marquées sont définitivement supprimés et irrécupérables.',
  pdfRedactConfirmResidualGeneral:
    'Les propriétés du document (titre, auteur), les signets et les pièces jointes ne sont pas supprimés par la biffure par zone.',
  pdfRedactConfirmResidualFound: 'Attention : « {term} » apparaît toujours dans : {channels}.',
  pdfRedactConfirmAttachments:
    'Ce document contient {count} pièce(s) jointe(s) qui ne seront pas supprimées.',
  pdfRedactConfirmSaveNew:
    'Le fichier d’origine reste intact. Un nouveau fichier ({name}) sera enregistré et ouvert.',
  pdfRedactConfirmSaveInPlace:
    'Les biffures seront appliquées directement à cette copie et ne pourront pas être annulées.',
  pdfRedactConfirmApply: 'Appliquer la biffure',
  pdfRedactChannelTitle: 'titre du document',
  pdfRedactChannelAuthor: 'auteur',
  pdfRedactChannelSubject: 'objet',
  pdfRedactChannelKeywords: 'mots-clés',
  pdfRedactChannelCreator: 'application source',
  pdfRedactChannelProducer: 'outil PDF',
  pdfRedactChannelXmp: 'métadonnées XMP',
  pdfRedactChannelOutline: 'signets',
  pdfRedactProgressTitle: 'Application de la biffure',
  pdfRedactStageChecking: 'Vérification du fichier…',
  pdfRedactStageApplying: 'Suppression définitive du contenu…',
  pdfRedactStageSaving: 'Enregistrement…',
  pdfRedactAppliedNew: 'Biffure définitive appliquée et enregistrée dans un nouveau fichier.',
  pdfRedactAppliedCopy: 'Biffure définitive appliquée à cette copie.',
  pdfRedactErrFormField:
    'Impossible de biffer un champ de formulaire. Créez d’abord une copie via [⋯] › Enregistrer sous › « Aplatir sur la page ».',
  pdfRedactErrSharedImage:
    'La biffure d’une image partagée à plusieurs endroits est bloquée par sécurité.',
  pdfRedactErrFormXObject:
    'Le contenu d’un groupe d’images spécial ne peut pas être biffé en toute sécurité.',
  pdfRedactErrOom:
    'Mémoire insuffisante sur l’appareil. Fermez d’autres applications ou biffez moins de zones à la fois.',
  pdfRedactErrFailed:
    'Impossible d’appliquer la biffure définitive. Le fichier d’origine et vos marques restent intacts.',
  pdfRedactLeaveTitle: 'Abandonner les marques ?',
  pdfRedactLeaveBody:
    'Vous avez {count} marque(s) de biffure non appliquée(s). Quitter laissera le contenu d’origine intact.',
  pdfRedactLeaveContinue: 'Continuer à marquer',
  pdfRedactLeaveDiscard: 'Abandonner et quitter',
  pdfRedactErrSameTarget:
    'Impossible d’écraser le fichier d’origine. Choisissez un autre nom de fichier.',
  pdfRedactSaveStructureFirst:
    'Des modifications de structure de pages ne sont pas enregistrées. Enregistrez-les avant de lancer le masquage permanent.',
  pdfRedactMarksClearedAfterStructureSave:
    'La structure des pages a changé : les marques précédentes ont été effacées. Veuillez marquer les zones à nouveau.',
  pdfRedactFindSkipped:
    '{count} occurrence(s) n’ont pas pu être couvertes automatiquement et ont été exclues. Masquez-les avec un cadre.',
  pdfRedactPostCheckResidual:
    'Attention : le texte marqué à masquer (« {terms} ») apparaît encore sur la ou les pages. Vérifiez et masquez-le avec un cadre.',
} as const satisfies Record<keyof typeof zh, string>
