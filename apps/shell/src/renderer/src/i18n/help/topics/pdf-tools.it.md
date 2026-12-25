# Strumenti PDF

Una finestra dedicata alle operazioni quotidiane sui PDF, partendo dall’attività desiderata. Il risultato viene sempre salvato come nuovo file senza modificare l’originale. Gli strumenti funzionano solo su questo PC e non usano l’IA.

## Come funziona

1. Nella schermata Home fai clic su **Strumenti PDF ›** accanto ad **Apri file**, oppure apri **Strumenti PDF** dalla scheda **Pagina** dell’editor PDF. Si apre una finestra separata.
2. Scegli un’operazione (o cercala per nome), seleziona o trascina i file richiesti, imposta le opzioni e fai clic su **Salva come nuovo file**.
3. Dopo il salvataggio, **Apri in una scheda** mostra subito il risultato, **Mostra nella cartella** apre la cartella e **Continua con questo file** passa direttamente il risultato allo strumento successivo.

## Gli strumenti

| Gruppo                 | Strumenti                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Organizza pagine       | Unisci PDF, Dividi PDF, Estrai pagine come PDF, Organizza pagine, Unione alternata, Inverti ordine, Ruota tutte, Rimuovi pagine bianche |
| Prepara per la stampa  | Prepara per fronte-retro, Combina pagine, Dimensioni pagina, Dividi pagine                                                              |
| Decora                 | Aggiungi uno sfondo                                                                                                                     |
| Pulisci                | Rimuovi annotazioni                                                                                                                     |
| Converti               | Immagini in PDF, Documenti in PDF, Esporta immagini, Converti PDF, Salva come testo, OCR PDF scansionato                                |
| Dimensioni e sicurezza | Riduci dimensioni, Aggiungi password, Rimuovi password, Ripara file, Oscurare i dati personali                                          |
| Nell’editor PDF        | Filigrana e intestazione/piè di pagina, Ritaglia pagine, Modifica, firma, oscura                                                        |

Le schede in **Nell’editor PDF** aprono il PDF scelto in una scheda dell’editor. Seleziona lì il comando dalla barra multifunzione.

## Buono a sapersi

- Non è possibile sovrascrivere un file di origine né un file aperto con modifiche non salvate.
- Puoi trascinare e rilasciare i file direttamente nella finestra. Gli strumenti per PDF singolo supportano anche **Modalità batch** per elaborare più PDF in un’unica cartella di destinazione (tranne Dividi PDF e Oscurare i dati personali).
- Se aggiungi un PDF protetto da password, inseriscila sul posto per sbloccare una copia non crittografata per questa operazione. Un file di cui non conosci la password non può essere aperto.
- **Riduci dimensioni** mostra la ripartizione dello spazio (immagini, font, flussi, metadati) e supporta livelli predefiniti, dimensione obiettivo, scala di grigi, ottimizzazione web e rimozione dei metadati.
- **Organizza pagine** consente di riordinare, ruotare, duplicare, eliminare o inserire pagine vuote dalle miniature e combinare pagine di più PDF.
- **Documenti in PDF** converte file Word, Excel, PowerPoint, HWP, Markdown, HTML, mappe mentali ed EPUB in PDF (singolarmente o uniti). Quando un file HTML o Markdown fa riferimento a immagini web remote, tali URL possono essere scaricati durante il rendering, come nella normale esportazione PDF.
- **OCR PDF scansionato** aggiunge un livello di testo invisibile e ricercabile ai PDF scansionati tramite il motore OCR offline integrato.
- **Ripara file** recupera solo le parti ancora leggibili. Apri il nuovo file e controlla che non manchino pagine.
- **Rimuovi pagine bianche** propone soltanto le candidate. Vengono rimosse solo le pagine spuntate, e qualsiasi pagina con almeno un carattere non è mai candidata.
- **Rimuovi annotazioni** conserva i campi modulo e rimuove i collegamenti solo se selezionati. Il testo delle annotazioni rimosse non resta nel nuovo file.
- **Dividi PDF** separa per intervalli personalizzati (anche uniti in un solo file), numero di pagine, segnalibri o dimensione massima, con formato del nome e sottocartella.

## Cercare e oscurare i dati personali

**Oscurare i dati personali** trova i dati personali nei PDF con livello di testo, ti lascia controllare ogni risultato e poi scrive un PDF oscurato e un file di testo con pseudonimi. Lavora solo su questo PC e non usa IA né rete.

- Scegli i tipi da cercare e il livello di corrispondenza. Metti prima in **Nomi da oscurare** i nomi che compaiono senza etichetta, come nell’intestazione di una pagina.
- I nomi coreani dell’elenco vengono trovati anche senza il cognome e quando un a capo o degli spazi li dividono. I nomi che sono anche parole comuni, come 지원 o 하늘, compaiono senza spunta con il testo intorno, così puoi decidere. Un nome di una sola sillaba non viene cercato da solo.
- Lavora su un solo PDF alla volta. **Cerca** passa per ogni pagina del file; premi **Nuova attività** prima di aggiungerne un altro.
- La tabella di controllo mostra pagina, tipo, valore e una nota. Nomi e indirizzi sono segnati come **Da controllare**. **Mostra valore** mostra un valore e **Tutto questo valore** seleziona o deseleziona ogni punto in cui compare.
- Niente viene oscurato da solo: si rimuove solo ciò che resta selezionato. **Segna altro** permette di tracciare un rettangolo su ciò che la ricerca ha mancato.
- Il PDF oscurato non si può annullare, e il file di testo sostituisce ogni valore con un segno come `{{성명1}}`. La tabella di corrispondenza resta in memoria finché non premi **Salva tabella** e non viene mai scritta accanto ai risultati.
- Anche le informazioni del documento, i segnalibri e gli allegati vengono ripuliti, e il risultato viene controllato prima di essere salvato. Una pagina che è solo un’immagine non si può cercare, e lo strumento lo dice invece di dichiarare il risultato pulito.

## Provalo per

| Situazione                                                                             | Strumenti da usare                        |
| -------------------------------------------------------------------------------------- | ----------------------------------------- |
| Stampare più documenti fronte-retro in una volta, facendo iniziare ciascuno sul fronte | Prepara per fronte-retro → Combina pagine |
| Unire pagine dispari e pari di uno scanner solo fronte in un unico PDF                 | Unione alternata                          |
| Riordinare pagine, eliminare quelle in eccesso o inserire una pagina bianca            | Organizza pagine                          |
| Rendere ricercabile un PDF scansionato                                                 | OCR PDF scansionato                       |
| Convertire file Office, HWP, Markdown, HTML, mappe mentali o EPUB in PDF               | Documenti in PDF                          |
| Salvare pagine PDF come immagini PNG o JPG (o archivio ZIP)                            | Esporta immagini                          |
| Convertire un PDF in Word, Excel, PowerPoint, HWPX, Markdown o EPUB                    | Converti PDF                              |
| Ridurre un PDF per rientrare nel limite degli allegati email                           | Riduci dimensioni                         |
| Applicare la carta intestata di un’azienda o ente su ogni pagina                       | Aggiungi uno sfondo                       |
| Ripulire i commenti prima di inviare un documento revisionato                          | Rimuovi annotazioni                       |
| Raccogliere più foto in un solo PDF scegliendo rotazione e qualità                     | Immagini in PDF                           |
| Un PDF scaricato solo in parte non si apre                                             | Ripara file                               |
