import type { zh } from './zh'

export const fr = {
  recording: 'Enregistrement en cours',
  paused: 'En pause',
  showRecording: 'Aller à l’enregistrement',
  unsavedTitle: 'Enregistrements non sauvegardés',
  recordedOn: 'Enregistré {when}',
  addedTo: 'Enregistré à la suite de {name}',
  unread: 'Une partie du son est illisible',
  endedDisk: 'Enregistrement terminé : plus d’espace',
  endedAppAbsent: 'Enregistrement terminé : l’application était fermée',
  endedSystem: 'Enregistrement terminé : ordinateur éteint ou session fermée',
  endedBroken: 'L’enregistrement s’est interrompu',
  checking: 'Vérification',
  open: 'Ouvrir',
  delete: 'Supprimer',
  openOne: 'Ouvrir {name}',
  deleteOne: 'Supprimer {name}',
  models: 'Modèles de transcription',
  modelsDesc:
    'Les modèles qui transcrivent les enregistrements occupent {size} sur cet ordinateur. Si vous les supprimez, ils seront téléchargés de nouveau au prochain besoin.',
  modelsDelete: 'Supprimer les modèles',
  modelsConfirm:
    'Supprimer les modèles de transcription ? Une transcription en cours s’arrête. Les enregistrements et le texte restent.',
  modelsFailed: 'Impossible de supprimer les modèles.',
} satisfies Record<keyof typeof zh, string>
