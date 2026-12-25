import type { zh } from './zh'

export const it = {
  noticeAskBreak: 'La registrazione è continuata dopo un’interruzione di {minutes} minuti',
  noticeAskBreakBody:
    'Conservare ciò che è stato registrato da allora oppure scartarlo e terminare?',
  noticeAskSleep: 'La registrazione si è fermata durante la sospensione del computer',
  noticeAskSleepBody: 'Riprendere a registrare o terminare qui?',
  noticeSwitched: 'Ora si registra con un altro microfono',
  noticeNoMicrophone: 'Nessun microfono funziona',
  noticeNoMicrophoneBody: 'La registrazione continua quando ne colleghi uno.',
  noticeNotAllowed: 'GenOffice non può usare il microfono',
  noticeNotAllowedBody: 'Consentilo nelle impostazioni del sistema e la registrazione continua.',
  noticeNotRecording: 'In questo momento non si sta registrando nulla',
  noticeNotRecordingBody: 'Un altro programma o il sistema sta usando il microfono.',
  noticeNoSound: 'Dal microfono non arriva suono',
  noticeNoSoundBody: 'Controlla se è disattivato. La registrazione continua.',
  noticeNoSpeech: 'Nessuno parla da 30 minuti',
  noticeNoSpeechBody: 'Stai ancora registrando?',
  noticePausedLong: 'La registrazione è in pausa da 30 minuti',
  noticePausedLongBody: 'Riprendere a registrare o terminare?',
  noticeDiskLow: 'Il disco è quasi pieno',
  noticeDiskLowBody: 'Quando lo spazio finisce, la registrazione viene salvata e terminata.',
  noticeCannotWrite: 'Impossibile scrivere la registrazione sul disco',
  noticeCannotWriteBody: 'Resta in memoria e la scrittura viene ritentata.',
  noticeMaySleep: 'Impossibile tenere attivo il computer',
  noticeMaySleepBody:
    'Se entra in sospensione, la registrazione si ferma. Usa il computer ogni tanto mentre registra.',
  noticeLost: 'La registrazione si è fermata e non è ripartita',
  noticeLostBody: 'Ciò che è stato registrato finora resta. Apri la registrazione.',
  noticeEndedDisk: 'La registrazione è terminata perché il disco è pieno',
  noticeEndedBody: 'Ciò che è stato registrato fino ad allora resta.',
} satisfies Record<keyof typeof zh, string>
