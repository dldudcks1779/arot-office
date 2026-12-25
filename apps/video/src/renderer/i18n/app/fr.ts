import type { zh } from './zh'

export const fr = {
  appName: 'Vidéo',
  untitled: 'Nouvelle vidéo',
  loading: 'Ouverture de l’éditeur vidéo…',
  failEditor: 'L’éditeur vidéo n’a pas pu démarrer.',
  btnRetry: 'Réessayer',
  menuOpenProject: 'Ouvrir un projet vidéo…',
  menuUpdate: 'Mettre à jour l’éditeur vidéo…',
  menuExport: 'Exporter en MP4…',
  exportFailed: 'Échec de l’export : {error}',
  exporting: 'Export en cours… {percent} %',
  exportDone: 'Enregistré sous {name}.',
  exportShow: 'Afficher dans le dossier',
  btnCancel: 'Annuler',
  btnClose: 'Fermer',
  speechAskTitle: 'Créer des sous-titres à partir de la voix ?',
  speechAsk:
    'Un modèle vocal ({size} Mo) doit être téléchargé une seule fois. Le son est traité uniquement sur cet ordinateur et n’est jamais envoyé ailleurs.',
  speechGet: 'Télécharger',
  speechGetting: 'Téléchargement du modèle vocal… {percent} %',
  speechHearing: 'Transcription de la voix… {percent} %',
  speechNoModel:
    'Il faut télécharger le modèle vocal pour créer des sous-titres à partir de la voix.',
  speechGetFailed:
    'Impossible de télécharger le modèle vocal. Vérifiez la connexion Internet et réessayez.',
  speechFailed: 'Impossible de transcrire la voix. Réessayez.',
  speechStopped: 'Transcription arrêtée.',
  speechRemove: 'Supprimer le modèle vocal…',
  speechRemoveAsk:
    'Supprimer le modèle vocal ({size} Mo) ? Les sous-titres déjà créés sont conservés. Il sera téléchargé à nouveau la prochaine fois que vous créerez des sous-titres à partir de la voix.',
  speechRemoveYes: 'Supprimer',
  speechNone: 'Aucun modèle vocal n’a été téléchargé.',
  musicDip: 'Baisser la musique quand on parle',
  musicNone: 'Cette vidéo n’a pas de musique ajustée par l’application.',
  musicNoSpeech: 'Aucun clip ne contient de parole : il n’y a rien sous quoi baisser la musique.',
  musicDipFailed: 'Impossible de baisser la musique pendant la parole. {reason}',
  musicStepChanged: 'La vidéo a changé depuis : cette étape ne peut être ni annulée ni rétablie.',
} satisfies Record<keyof typeof zh, string>
