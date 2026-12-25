import type { zh } from './zh'

export const it = {
  pdfRedactTitle: 'Oscuramento permanente',
  pdfRedactModeGroup: 'Modalità di oscuramento',
  pdfRedactModeText: 'Testo',
  pdfRedactModeRect: 'Riquadro',
  pdfRedactModeFind: 'Trova',
  pdfRedactCount: '{count} segnata/e',
  pdfRedactCountEmpty: 'Nessun segno',
  pdfRedactClearAll: 'Cancella tutto',
  pdfRedactApply: 'Applica',
  pdfRedactClose: 'Chiudi oscuramento',
  pdfRedactMarkAction: 'Segna per oscurare',
  pdfRedactDeleteMark: 'Rimuovi segno',
  pdfRedactMarkLabel: 'Segno di oscuramento {index}',
  pdfRedactResizeCorner: 'Ridimensiona area',
  pdfRedactTooSmall: 'Disegna un’area leggermente più grande.',
  pdfRedactNoTextOnPage:
    'Questa pagina non ha testo selezionabile. Disegna un riquadro per oscurare.',
  pdfRedactCapReached:
    'Puoi applicare fino a 500 aree per volta. Applica le prime 500 e poi continua.',
  pdfRedactStructureBlocked:
    'Impossibile modificare la struttura delle pagine con oscuramenti in sospeso.',
  pdfRedactFindTitle: 'Trova e oscura tutto',
  pdfRedactFindPlaceholder: 'Inserisci il testo da oscurare',
  pdfRedactFindRun: 'Trova',
  pdfRedactFindMatchCase: 'Maiuscole/minuscole',
  pdfRedactFindWholeWord: 'Parola intera',
  pdfRedactFindScanning: 'Ricerca nel documento… ({scanned}/{total})',
  pdfRedactFindStop: 'Ferma',
  pdfRedactFindEmptyQuery: 'Inserisci un testo da cercare nell’intero documento.',
  pdfRedactFindNoHits: 'Nessun testo corrispondente trovato.',
  pdfRedactFindNoTextLayer:
    'Questo documento non contiene testo ricercabile. Disegna direttamente i riquadri.',
  pdfRedactFindSwitchRect: 'Oscura con riquadro',
  pdfRedactFindPageHeader: 'Pagina {page}',
  pdfRedactFindSelectAll: 'Seleziona tutto',
  pdfRedactFindMarkSelected: 'Segna {count} selezionati',
  pdfRedactFindMarkAll: 'Segna tutto ({count})',
  pdfRedactSaveFirstTitle: 'Salvare prima le altre modifiche?',
  pdfRedactSaveFirstBody:
    'Salva le altre modifiche in sospeso prima di applicare l’oscuramento permanente.',
  pdfRedactSaveFirstConfirm: 'Salva e continua',
  pdfRedactConfirmTitle: 'Applica oscuramento permanente',
  pdfRedactConfirmSummary: 'Rimozione permanente di {count} area/e su {pages} pagina/e.',
  pdfRedactConfirmIrreversible:
    'Una volta applicato, testo, immagini e annotazioni nelle aree segnate vengono rimossi definitivamente.',
  pdfRedactConfirmResidualGeneral:
    'Proprietà del documento (titolo, autore), segnalibri e allegati non vengono rimossi dall’oscuramento per area.',
  pdfRedactConfirmResidualFound: 'Attenzione: «{term}» è ancora presente in: {channels}.',
  pdfRedactConfirmAttachments:
    'Questo documento contiene {count} allegato/i che non verranno rimossi.',
  pdfRedactConfirmSaveNew:
    'Il file originale rimane intatto. Verrà salvato e aperto un nuovo file ({name}).',
  pdfRedactConfirmSaveInPlace:
    'Le modifiche verranno applicate direttamente a questa copia e non potranno essere annullate.',
  pdfRedactConfirmApply: 'Applica oscuramento',
  pdfRedactChannelTitle: 'titolo documento',
  pdfRedactChannelAuthor: 'autore',
  pdfRedactChannelSubject: 'oggetto',
  pdfRedactChannelKeywords: 'parole chiave',
  pdfRedactChannelCreator: 'creatore',
  pdfRedactChannelProducer: 'produttore',
  pdfRedactChannelXmp: 'metadati XMP',
  pdfRedactChannelOutline: 'segnalibri',
  pdfRedactProgressTitle: 'Applicazione oscuramento',
  pdfRedactStageChecking: 'Verifica file…',
  pdfRedactStageApplying: 'Rimozione permanente…',
  pdfRedactStageSaving: 'Salvataggio…',
  pdfRedactAppliedNew: 'Oscuramento permanente applicato e salvato come nuovo file.',
  pdfRedactAppliedCopy: 'Oscuramento permanente applicato a questa copia.',
  pdfRedactErrFormField:
    'Impossibile oscurare campi modulo. Crea prima una copia tramite [⋯] › Salva con nome › «Unisci alla pagina».',
  pdfRedactErrSharedImage:
    'Per sicurezza è bloccato l’oscuramento su immagini condivise in più punti.',
  pdfRedactErrFormXObject:
    'Il contenuto di un gruppo immagini speciale non può essere oscurato in sicurezza.',
  pdfRedactErrOom: 'Memoria insufficiente. Chiudi altre app o oscura meno aree per volta.',
  pdfRedactErrFailed:
    'Impossibile applicare l’oscuramento permanente. File originale e segni restano intatti.',
  pdfRedactLeaveTitle: 'Scartare i segni e uscire?',
  pdfRedactLeaveBody:
    'Ci sono {count} segni non applicati. Uscendo ora il contenuto originale rimarrà intatto.',
  pdfRedactLeaveContinue: 'Continua a segnare',
  pdfRedactLeaveDiscard: 'Scarta ed esci',
  pdfRedactErrSameTarget:
    'Impossibile sovrascrivere il file originale. Scegli un altro nome di file.',
  pdfRedactSaveStructureFirst:
    'Sono presenti modifiche alla struttura delle pagine non salvate. Salvale prima di avviare l’oscuramento permanente.',
  pdfRedactMarksClearedAfterStructureSave:
    'La struttura delle pagine è cambiata, quindi i segni precedenti sono stati cancellati. Seleziona di nuovo le aree.',
  pdfRedactFindSkipped:
    '{count} corrispondenza/e non possono essere coperte automaticamente e sono state escluse. Oscurale con un riquadro.',
  pdfRedactPostCheckResidual:
    'Attenzione: il testo contrassegnato per l’oscuramento (“{terms}”) è ancora presente nella pagina. Controlla e oscura con un riquadro.',
} as const satisfies Record<keyof typeof zh, string>
