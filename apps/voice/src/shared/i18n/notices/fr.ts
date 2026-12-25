import type { zh } from './zh'

export const fr = {
  noticeAskBreak: 'L’enregistrement a repris après une coupure de {minutes} minutes',
  noticeAskBreakBody: 'Garder ce qui a été enregistré depuis, ou le supprimer et terminer ?',
  noticeAskSleep: 'L’enregistrement s’est arrêté pendant la veille de l’ordinateur',
  noticeAskSleepBody: 'Reprendre l’enregistrement, ou terminer ici ?',
  noticeSwitched: 'L’enregistrement utilise maintenant un autre microphone',
  noticeNoMicrophone: 'Aucun microphone ne fonctionne',
  noticeNoMicrophoneBody: 'L’enregistrement reprend quand vous en branchez un.',
  noticeNotAllowed: 'GenOffice n’a pas accès au microphone',
  noticeNotAllowedBody: 'Autorisez-le dans les paramètres du système et l’enregistrement reprend.',
  noticeNotRecording: 'Rien n’est enregistré en ce moment',
  noticeNotRecordingBody: 'Un autre programme ou le système occupe le microphone.',
  noticeNoSound: 'Aucun son ne vient du microphone',
  noticeNoSoundBody: 'Vérifiez s’il est coupé. L’enregistrement continue.',
  noticeNoSpeech: 'Personne n’a parlé depuis 30 minutes',
  noticeNoSpeechBody: 'Enregistrez-vous toujours ?',
  noticePausedLong: 'L’enregistrement est en pause depuis 30 minutes',
  noticePausedLongBody: 'Reprendre l’enregistrement, ou terminer ?',
  noticeDiskLow: 'Le disque est presque plein',
  noticeDiskLowBody:
    'Quand il n’y aura plus d’espace, l’enregistrement sera sauvegardé et s’arrêtera.',
  noticeCannotWrite: 'Impossible d’écrire l’enregistrement sur le disque',
  noticeCannotWriteBody: 'Il est gardé en mémoire et l’écriture est retentée.',
  noticeMaySleep: 'Impossible d’empêcher la mise en veille de l’ordinateur',
  noticeMaySleepBody:
    'S’il se met en veille, l’enregistrement s’arrête. Utilisez l’ordinateur de temps en temps pendant l’enregistrement.',
  noticeLost: 'L’enregistrement s’est arrêté et n’a pas pu reprendre',
  noticeLostBody: 'Ce qui a été enregistré jusqu’ici est conservé. Ouvrez l’enregistrement.',
  noticeEndedDisk: 'L’enregistrement s’est terminé car le disque est plein',
  noticeEndedBody: 'Ce qui a été enregistré jusque-là est conservé.',
} satisfies Record<keyof typeof zh, string>
