import type { zh } from './zh'

export const it = {
  recordingName: 'Registrazione {when}',
  noteFiles: 'Note vocali',
  dlgSaveTitle: 'Salva nota vocale',
  dlgPickModel: 'Scegli un file di modello vocale',
  modelFiles: 'Modelli vocali',
  dlgOpenSound: 'Apri un file audio',
  soundFiles: 'File audio',
  allFiles: 'Tutti i file',

  dlgMakeTitle: 'Crea un documento',
  filesHwp: 'Documenti HWP',
  filesWord: 'Documenti Word',
  filesExcel: 'Cartelle di lavoro Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Testo',
  filesSubtitles: 'Sottotitoli',
  replaceMsg: '“{name}” esiste già. Sostituirlo?',
  replaceDetail: 'Il contenuto attuale di quel file andrà perso.',
  openNow: 'Quel file è aperto in questo momento. Scegli un altro nome.',
  failMake:
    'Creazione non riuscita. La nota è com’era. Prova con un altro nome o un’altra posizione.',

  btnSave: 'Salva',
  btnDontSave: 'Non salvare',
  btnCancel: 'Annulla',
  btnLater: 'Più tardi',
  btnDiscard: 'Scarta',
  btnDelete: 'Elimina',
  btnReplace: 'Sostituisci',
  btnKeepRecording: 'Continua a registrare',
  btnFinishAndClose: 'Termina registrazione e chiudi',
  btnSaveAs: 'Salva con un altro nome',
  btnTryAgain: 'Riprova',
  btnOk: 'OK',

  closeUnsavedMsg: 'Salvare le modifiche a “{name}”?',
  closeUnsavedDetail: 'Se non salvi, le tue correzioni vanno perse. Il testo trascritto resta.',

  recordingMsg: 'Stai registrando.',
  recordingTabDetail:
    'Se continui a registrare, si chiude solo la scheda. Il pulsante “Registrazione in corso” la riporta.',
  recordingHideDetail:
    'Se continui a registrare, si nasconde solo la finestra. L’icona accanto all’orologio la riporta.',
  recordingMinimizeDetail: 'Se continui a registrare, la finestra viene ridotta a icona.',

  noAnswerMsg:
    'Il programma di registrazione non risponde, quindi la registrazione non è ancora terminata. Il suono registrato finora è su questo computer. Riprova tra poco.',
  endedUnsettledMsg:
    'La registrazione è terminata. Il suono è nell’elenco delle registrazioni non salvate su questo computer.',

  settleMsg: 'Salvare la registrazione?',
  settleDetail:
    'Se scegli Più tardi, resta nell’elenco delle registrazioni non salvate su questo computer.',
  discardMsg: 'Scartare questa registrazione?',
  discardDetail: 'Il suono viene eliminato. L’operazione è irreversibile.',
  discardAddedDetail:
    'Viene eliminato solo ciò che hai appena registrato. La nota originale resta. L’operazione è irreversibile.',

  deleteMsg: 'Eliminare questa registrazione?',
  deleteWithAddedDetail:
    'Viene eliminato anche tutto ciò che è stato registrato di seguito. L’operazione è irreversibile.',
  deleteChangesMsg: 'Andranno perse anche le correzioni.',
  deleteChangesDetail:
    'La nota a cui è stata aggiunta questa registrazione non è leggibile, quindi le correzioni non salvate non sono state riportate lì. Eliminare comunque?',
  deleteRefusedMsg:
    'È aperta in una scheda o ancora in fase di controllo, quindi non è stata eliminata.',

  changedMsg: 'Questa nota è stata modificata altrove.',
  changedDetail:
    'Per conservare entrambe le versioni, ciò che vedi qui viene salvato con un altro nome. Il file resta com’è.',
  goneMsg: 'Il file di questa nota non c’è più.',
  goneDetail: 'Forse è stato spostato o eliminato. Salva ciò che vedi qui con un altro nome.',
  notReplacedMsg:
    'Qui un file non può essere sostituito in modo sicuro. Il file originale è rimasto com’era. Salva con un altro nome o in un altro posto.',
  inUseMsg: 'Un altro programma sta usando questo file, quindi non è stato salvato.',
  inUseDetail:
    'Chiudi il file in quel programma o attendi un momento, poi riprova. Il file originale è rimasto com’era.',
  openElsewhere: 'Quel file è aperto in un’altra scheda. Scegli un altro nome.',

  updateHeldMsg: 'GenOffice installerà l’aggiornamento quando terminerai la registrazione.',

  failNotANote: 'Questo file non è una nota vocale.',
  failTooLarge: 'Questa nota vocale è troppo grande per essere aperta.',
  failUnreadable: 'Impossibile leggere il file.',
  failGone: 'Questa registrazione non c’è più.',
  failNoRecorder: 'Manca una parte di GenOffice necessaria alle note vocali. Reinstalla GenOffice.',
  failSave: 'Impossibile salvare la nota. La registrazione è ancora su questo computer.',
  failNoSpace: 'Il disco è pieno. La registrazione è ancora su questo computer.',
  failDeleteSound: 'Impossibile eliminare il suono.',

  trayRecording: 'Registrazione in corso',
  trayPaused: 'Registrazione in pausa',
  trayOpen: 'Mostra la registrazione',
} satisfies Record<keyof typeof zh, string>
