import type { zh } from './zh'

export const fr = {
  recordingName: 'Enregistrement {when}',
  noteFiles: 'Notes vocales',
  dlgSaveTitle: 'Enregistrer la note vocale',
  dlgPickModel: 'Choisir un fichier de modèle de reconnaissance vocale',
  modelFiles: 'Modèles de reconnaissance vocale',
  dlgOpenSound: 'Ouvrir un fichier audio',
  soundFiles: 'Fichiers audio',
  allFiles: 'Tous les fichiers',

  dlgMakeTitle: 'Créer un document',
  filesHwp: 'Documents HWP',
  filesWord: 'Documents Word',
  filesExcel: 'Classeurs Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Texte',
  filesSubtitles: 'Sous-titres',
  replaceMsg: '« {name} » existe déjà. Le remplacer ?',
  replaceDetail: 'Le contenu actuel de ce fichier sera perdu.',
  openNow: 'Ce fichier est actuellement ouvert. Choisissez un autre nom.',
  failMake:
    'Création impossible. La note est inchangée. Essayez un autre nom ou un autre emplacement.',

  btnSave: 'Enregistrer',
  btnDontSave: 'Ne pas enregistrer',
  btnCancel: 'Annuler',
  btnLater: 'Plus tard',
  btnDiscard: 'Supprimer',
  btnDelete: 'Supprimer',
  btnReplace: 'Remplacer',
  btnKeepRecording: 'Continuer l’enregistrement',
  btnFinishAndClose: 'Terminer l’enregistrement et fermer',
  btnSaveAs: 'Enregistrer sous un autre nom',
  btnTryAgain: 'Réessayer',
  btnOk: 'OK',

  closeUnsavedMsg: 'Enregistrer les modifications de « {name} » ?',
  closeUnsavedDetail:
    'Si vous n’enregistrez pas le fichier, vos corrections sont perdues. Le texte transcrit reste.',

  recordingMsg: 'Un enregistrement est en cours.',
  recordingTabDetail:
    'Si vous continuez l’enregistrement, seul l’onglet se ferme. Le bouton « Enregistrement en cours » le fait revenir.',
  recordingHideDetail:
    'Si vous continuez l’enregistrement, seule la fenêtre est masquée. L’icône près de l’horloge la fait revenir.',
  recordingMinimizeDetail: 'Si vous continuez l’enregistrement, la fenêtre est réduite.',

  noAnswerMsg:
    'L’enregistreur ne répond pas, l’enregistrement n’est donc pas encore terminé. Le son obtenu jusqu’ici est sur cet ordinateur. Réessayez dans un instant.',
  endedUnsettledMsg:
    'L’enregistrement est terminé. Le son se trouve dans la liste des enregistrements non sauvegardés de cet ordinateur.',

  settleMsg: 'Conserver cet enregistrement dans un fichier ?',
  settleDetail:
    'Si vous choisissez Plus tard, il reste dans la liste des enregistrements non sauvegardés de cet ordinateur.',
  discardMsg: 'Supprimer cet enregistrement ?',
  discardDetail: 'Le son est supprimé. Cette action est irréversible.',
  discardAddedDetail:
    'Seul ce que vous venez d’enregistrer est supprimé. La note d’origine reste. Cette action est irréversible.',

  deleteMsg: 'Supprimer cet enregistrement ?',
  deleteWithAddedDetail:
    'Tout ce qui a été enregistré à la suite est supprimé aussi. Cette action est irréversible.',
  deleteChangesMsg: 'Les corrections seront perdues aussi.',
  deleteChangesDetail:
    'La note à laquelle cet enregistrement s’ajoute est illisible, les corrections non enregistrées n’ont donc pas pu y être remises. Supprimer quand même ?',
  deleteRefusedMsg:
    'Il est ouvert dans un onglet ou encore en cours de vérification, il n’a donc pas été supprimé.',

  changedMsg: 'Cette note a été modifiée ailleurs.',
  changedDetail:
    'Pour garder les deux versions, ce que vous voyez ici est enregistré sous un autre nom. Le fichier reste tel quel.',
  goneMsg: 'Le fichier de cette note a disparu.',
  goneDetail:
    'Il a peut-être été déplacé ou supprimé. Enregistrez ce que vous voyez ici sous un autre nom.',
  notReplacedMsg:
    'Un fichier ne peut pas être remplacé sans risque à cet endroit. Le fichier d’origine est intact. Enregistrez sous un autre nom ou ailleurs.',
  inUseMsg: 'Un autre programme utilise ce fichier, il n’a donc pas été enregistré.',
  inUseDetail:
    'Fermez le fichier dans ce programme ou attendez un instant, puis réessayez. Le fichier d’origine est intact.',
  openElsewhere: 'Ce fichier est ouvert dans un autre onglet. Choisissez un autre nom.',

  updateHeldMsg: 'GenOffice installe la mise à jour quand vous terminez l’enregistrement.',

  failNotANote: 'Ce fichier n’est pas une note vocale.',
  failTooLarge: 'Cette note vocale est trop volumineuse pour être ouverte.',
  failUnreadable: 'Impossible de lire le fichier.',
  failGone: 'Cet enregistrement n’existe plus.',
  failNoRecorder:
    'Un composant de GenOffice nécessaire aux notes vocales est absent. Réinstallez GenOffice.',
  failSave:
    'Impossible d’enregistrer la note. Votre enregistrement est toujours sur cet ordinateur.',
  failNoSpace: 'Le disque est plein. Votre enregistrement est toujours sur cet ordinateur.',
  failDeleteSound: 'Impossible de supprimer le son.',

  trayRecording: 'Enregistrement en cours',
  trayPaused: 'Enregistrement en pause',
  trayOpen: 'Afficher l’enregistrement',
} satisfies Record<keyof typeof zh, string>
