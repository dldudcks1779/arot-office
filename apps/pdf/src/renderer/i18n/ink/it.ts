import type { zh } from './zh'

export const it = {
  inkPen: 'Penna',
  inkPenHint:
    'Scrivi con la penna. In ▾ scegli stilografica o biro, spessore e colore. La stilografica segue la pressione di una tavoletta grafica',
  inkPenMenu: 'Tipo, spessore e colore della penna',
  inkFountain: 'Stilografica',
  inkBallpoint: 'Biro',
  inkKind: 'Tipo',
  inkWidth: 'Spessore',
  inkColor: 'Colore',
  inkHighlighter: 'Evidenziatore a mano',
  inkHighlighterHint:
    'Traccia a mano una linea semitrasparente che non si aggancia al testo. Fermati un attimo alla fine per renderla dritta. Clic destro per colore e spessore',
  inkTextBox: 'Casella di testo di annotazione',
  inkTextBoxHint:
    'Aggiunge testo come casella di testo di annotazione. Le altre app PDF la mostrano come annotazione e il testo del documento non cambia',
  inkEraser: 'Gomma',
  inkEraserHint:
    'Gomma: cancella anche scrittura, forme ed evidenziazioni salvate. Firme ed evidenziazioni con nota non vengono cancellate',
  inkTextPlaceholder: 'Digita il testo',
  inkTextDone: 'Fine',
  inkTextBold: 'Grassetto',
  inkTextFont: 'Carattere',
  inkTextSize: 'Dimensione',
  inkTextColor: 'Colore del testo',
  inkSelectSaved: 'Fai clic per selezionare',
  inkTextUndrawable:
    'In questo carattere mancano alcuni glifi. Scegli un altro carattere o rimuovili.',
  inkRedrawOthers: 'La scrittura fatta in altre app cambierà leggermente aspetto.',
  inkMemoSkip: 'Per rimuovere un’evidenziazione con nota, fai clic su di essa ed eliminala.',
  inkLocked: 'Questa annotazione è bloccata e non si può modificare.',
  inkRepliedWhole: 'La scrittura con risposte viene sempre eliminata per intero.',
  inkRewriteSkipped:
    'Non è stato possibile salvare le modifiche alla scrittura a pagina {pages}, lasciate com’erano',
  inkTextBoxSkipped:
    'Non è stato possibile salvare le caselle di testo di annotazione a pagina {pages}',
  inkMarginSkipped: 'Non è stato possibile salvare le modifiche dei margini a pagina {pages}',
  inkMoveSkipped: 'Non è stato possibile salvare lo spostamento delle annotazioni a pagina {pages}',
  inkTextEdit: 'Modifica testo',
  inkTextBoxReplied:
    'Una casella di testo con risposte non può cambiare testo o formato. Puoi solo spostarla o eliminarla.',
  inkTextBoxTarget:
    'Clic per selezionare · trascina per spostare · doppio clic per modificare il testo',
  inkTextBoxResize: 'Trascina per cambiare la larghezza della casella',
  inkColorBlack: 'Nero',
  inkColorBlue: 'Blu',
  inkColorRed: 'Rosso',
  inkColorGreen: 'Verde',
  inkColorYellow: 'Giallo',
  inkColorPink: 'Rosa',
  inkColorOrange: 'Arancione',
  inkEngineLoading:
    'Gli strumenti di scrittura a mano sono ancora in preparazione. Riprova tra un attimo.',
} satisfies Record<keyof typeof zh, string>
