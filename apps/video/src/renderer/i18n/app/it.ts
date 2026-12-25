import type { zh } from './zh'

export const it = {
  appName: 'Video',
  untitled: 'Nuovo video',
  loading: 'Apertura dell’editor video…',
  failEditor: 'Impossibile avviare l’editor video.',
  btnRetry: 'Riprova',
  menuOpenProject: 'Apri progetto video…',
  menuUpdate: 'Aggiorna editor video…',
  menuExport: 'Esporta in MP4…',
  exportFailed: 'Esportazione non riuscita: {error}',
  exporting: 'Esportazione in corso… {percent}%',
  exportDone: 'Salvato come {name}.',
  exportShow: 'Mostra nella cartella',
  btnCancel: 'Annulla',
  btnClose: 'Chiudi',
  speechAskTitle: 'Creare sottotitoli dal parlato?',
  speechAsk:
    'Un modello vocale ({size} MB) va scaricato una sola volta. L’audio viene elaborato solo su questo computer e non viene mai inviato altrove.',
  speechGet: 'Scarica',
  speechGetting: 'Download del modello vocale… {percent}%',
  speechHearing: 'Trascrizione del parlato… {percent}%',
  speechNoModel: 'Per creare sottotitoli dal parlato bisogna scaricare il modello vocale.',
  speechGetFailed:
    'Impossibile scaricare il modello vocale. Controlla la connessione a Internet e riprova.',
  speechFailed: 'Impossibile trascrivere il parlato. Riprova.',
  speechStopped: 'Trascrizione interrotta.',
  speechRemove: 'Elimina modello vocale…',
  speechRemoveAsk:
    'Eliminare il modello vocale ({size} MB)? I sottotitoli già creati restano. Verrà scaricato di nuovo la prossima volta che crei sottotitoli dal parlato.',
  speechRemoveYes: 'Elimina',
  speechNone: 'Nessun modello vocale scaricato.',
  musicDip: 'Abbassa la musica quando si parla',
  musicNone: 'Questo video non ha musica adattata dall’app.',
  musicNoSpeech: 'Nessuna clip contiene parlato, quindi non c’è dove abbassare la musica.',
  musicDipFailed: 'Impossibile abbassare la musica durante il parlato. {reason}',
  musicStepChanged:
    'Il video è cambiato nel frattempo, quindi questo passaggio non può essere annullato né ripetuto.',
} satisfies Record<keyof typeof zh, string>
