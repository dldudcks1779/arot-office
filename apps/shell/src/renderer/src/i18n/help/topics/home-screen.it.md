# La schermata Home: dove si trovano i tuoi file

Home è la pagina iniziale di GenOffice: una barra di navigazione a sinistra; a destra, i riquadri dei nuovi documenti, il pulsante **Apri file** e l'elenco dei tuoi file.

## Navigazione laterale

- **Recenti**: i file che hai aperto di recente. Ogni riga è datata — oggi, ieri o la data. In Impostazioni → Generali puoi nascondere l’elenco nella schermata iniziale o disattivare la registrazione. Puoi anche cancellare l’elenco da qui.
- **Preferiti**: i file che hai messo tra i preferiti. Passa il puntatore su una riga di file e fai clic sulla stella per aggiungerlo o rimuoverlo. **Sposta nel gruppo** nel menu ⋯ ordina i preferiti in gruppi con nome; la vista Preferiti filtra per gruppo.
- **Guida dell’utente**: apre questa guida.
- **Ask AI**: il pannello della base di conoscenza — poni domande e ottieni risposte citate dai tuoi file preferiti (vedi sotto).
- **Progetti**: le cartelle (progetti) con cui l'IA può lavorare. Crea un progetto o usa una cartella esistente, e aprine uno per gestirne istruzioni, memoria, file e chat. Vedi [Progetti](help://projects).
- **Cartelle**: le directory che aggiungi alla barra laterale con **Aggiungi cartella…**, oppure che ci trascini dal gestore di file. Ognuna diventa una radice che puoi aprire, riempire di sottocartelle, rinominare e rimuovere; una radice che va offline viene mostrata come non disponibile e può essere tolta dall'elenco. **Nuova cartella** ne crea un'altra.
- **La riga in fondo**: mostra se l'IA è collegata — **Collega l’IA**, oppure il nome dell'abbonamento collegato — e apre le Impostazioni.

Qui non c’è alcuna voce Cestino. I file eliminati finiscono nel cestino di sistema, e recuperarli è compito del sistema operativo.

## L'elenco dei file

Il titolo dell'elenco, i filtri per tipo (**Tutti**, ...) e la casella di ricerca stanno su un'unica riga, e sotto l'elenco compare in un solo riquadro bordato. Ogni riga mostra un'icona, il nome del file, la data di modifica e altro. Il **⋯ menu** della riga offre:

- **Apri** e **Mostra nella cartella** per individuare il file nel gestore di file.
- **Copia percorso**.
- **Sposta nella cartella…**: apre un selettore di cartelle e sposta davvero il file; se la destinazione contiene già un file con lo stesso nome, puoi saltare, sovrascrivere o rinominare.
- **Rinomina**: rinomina direttamente lì, con l'estensione conservata automaticamente.
- **Aggiungi ai preferiti / Rimuovi dai preferiti** — i preferiti sopravvivono al riavvio e seguono il file quando lo rinomini.
- **Duplica**: crea una copia nella stessa cartella.
- **Elimina**: sposta il file nel cestino di sistema — non è un'eliminazione definitiva.
- **Rimuovi dall'elenco**, nella vista **Recenti** di primo livello, per far sparire una voce senza toccare il file.

### Più file insieme

Spunta la casella di una riga, o fai ⌘/ctrl-clic, per comporre una selezione; la casella dell'intestazione seleziona tutto ciò che è attualmente elencato, e una barra sopra l'elenco indica (**{n} selezionati**) quanti sono selezionati e offre **Sposta nella cartella…** ed **Elimina file** per tutto l'insieme. Puoi anche trascinare una selezione multipla su una cartella nella barra laterale.

## Ricerca

La casella di ricerca sulla riga sopra l'elenco dei file filtra contemporaneamente due cose:

- **Nomi dei file**: filtro rapido per nome.
- **Contenuto dei file**: GenOffice indicizza i tuoi file in background (il testo dentro docx/odt/xlsx/pptx/pdf/md/html), così cercando nel corpo del testo trovi file. L'ambito e le opzioni si impostano nelle impostazioni di ricerca.

## Crea nuovo

I piccoli riquadri sotto **Crea nuovo** creano un nuovo documento in un solo passaggio. Ogni riquadro mostra l'icona e il nome del formato; passandoci sopra con il puntatore vedi l'estensione. Facendo clic su un riquadro viene creato un file di quel tipo e aperto il relativo editor — puoi metterti a scrivere subito oppure lasciare che sia l'IA a preparare una bozza per te (ogni editor ha un **pulsante AI** nella barra multifunzione e **Chiedi all'IA** nel menu contestuale della selezione).

Il nuovo file viene creato nella cartella attualmente selezionata nella barra laterale; se non è selezionata alcuna, va nella cartella predefinita.

Per nascondere i riquadri o cambiarne l’ordine, usa **Nuovi documenti nella Home** in Impostazioni → Generale. Un tipo disattivato sparisce solo dai riquadri e dai menu Nuovo; i suoi file si aprono come prima. Nella Home, ⌘N/Ctrl+N crea il primo tipo ancora visibile. Disattivare un editor in Impostazioni → Editor e IA è un’altra cosa: spariscono anche i suoi riquadri e le sue voci di menu, e aprire i suoi file chiede prima conferma.

Cosa fanno alcuni riquadri:

- **Docs** (.docx): un documento di testo vuoto nell'editor Docs. Il file viene scritto su disco solo al **primo salvataggio**; i nuovi documenti si aprono con il pannello IA espanso (puoi disattivarlo in Impostazioni → «Apri il pannello IA nei nuovi documenti»).
- **Sheets** (.xlsx): un foglio di calcolo vuoto nell'editor Sheets. Finché non salvi, su disco non esiste alcun file — il nome è prenotato per il primo salvataggio; dopo la prima generazione con l'IA il file può anche essere rinominato automaticamente in base al suo contenuto.
- **Slides** (.pptx): una presentazione vuota nell'editor Slides.
- **Markdown** (.md): un documento Markdown vuoto nell'editor Markdown.
- **HTML** (.html): una pagina web vuota nell'editor HTML.
- **PDF** (.pdf): diverso dagli altri — crea **immediatamente** un vero PDF vuoto di una sola pagina nella cartella di destinazione e lo apre come file normale (l'editor PDF lavora su file reali). Utile per annotare, oscurare o aggiungere testo; al primo salvataggio il file può essere rinominato automaticamente in base al suo contenuto.

Sotto i riquadri, il pulsante **Apri file** apre un selettore di file di sistema per Word (.docx/.doc/.odt), Excel (.xlsx/.xlsm/.xls/.csv/.tsv), PowerPoint (.pptx/.ppt), PDF, Markdown (.md/.markdown) e pagine web (.html/.htm). È possibile selezionare più file; ogni file ottiene la propria scheda. Anche i file di testo (.txt, .json) si aprono da qui — atterrano nella vista sorgente dell'editor Markdown. **Strumenti PDF ›**, accanto, apre la finestra [Strumenti PDF](help://pdf-tools).

> Suggerimento: File ▸ Nuovo nella barra dei menu crea gli stessi tipi di documento (⌘N/Ctrl+N crea per impostazione predefinita un documento di testo); trascinando un file nella finestra lo si apre.

## Chiedi alla tua base di conoscenza

- Preferisci prima dei file (qualsiasi tipo che l'app legga); l'intestazione del pannello conta il corpus, e una base vuota ti invita a preferire qualcosa.
- Le risposte citano i file di provenienza; clicca una citazione per aprire il file nel suo editor.
- Richiede un'IA collegata; vedi [Connessione con abbonamento](help://subscription). La conversazione vive solo in memoria — chiudere l'app la termina.
- Scegli un progetto sotto il campo di input e anche i file della cartella vengono cercati e letti, mentre la chat viene conservata in quella cartella così puoi continuare in un altro editor. Senza progetto, la chat vive solo in memoria, come sopra.
- La ricerca gira sull'indice locale dei file, come quella della Home; i file spariti escono dal corpus in silenzio.
- I gruppi ordinano solo l'elenco Preferiti — la base di conoscenza abbraccia sempre tutti i file preferiti.
