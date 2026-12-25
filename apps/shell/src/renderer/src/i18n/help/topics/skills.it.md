# Abilità

Un'abilità è un insieme di istruzioni di lavoro per l'IA. Scrivi una volta sola ciò che fai di continuo — i passaggi per riordinare gli appunti di una riunione, il tono di un rapporto, i punti da controllare ogni volta — e potrai richiamarla nel pannello IA, oppure l'IA la userà da sola quando è adatta. Un'abilità è una cartella con un file `SKILL.md` in un formato aperto, quindi un'abilità creata in GenOffice funziona così com'è anche in Claude Code o in Codex.

## Attivare e disattivare le abilità

**Impostazioni ▸ Abilità** elenca le abilità presenti su questo PC, raggruppate in base alla provenienza. Ogni abilità è mostrata con il suo nome, come fanno gli agenti di programmazione. Con la casella di ricerca in alto puoi trovarne una per nome o descrizione. Una tua abilità che ha un titolo mostra quel titolo in questo elenco, nell’elenco di `/` e sui chip, con il nome in piccolo accanto. Puoi cercare anche per titolo. Un nome assegnato dall’app (`skill-…`) non viene mostrato accanto al titolo.

| Provenienza                    | Che cosa contiene                                             | All'inizio  |
| ------------------------------ | ------------------------------------------------------------- | ----------- |
| **Integrate**                  | Le abilità fornite con GenOffice                              | Attive      |
| **Le mie abilità**             | Le abilità che hai aggiunto o creato (`~/.ieumoffice/skills`) | Attive      |
| **Cartella abilità di Claude** | Le abilità in `~/.claude/skills`                              | Disattivate |
| **Plugin di Claude**           | Le abilità dei plugin Claude installati                       | Disattivate |
| **Cartella abilità di Codex**  | Le abilità in `~/.agents/skills`                              | Disattivate |

- L'interruttore attiva o disattiva un'abilità. La stessa impostazione vale per il pannello IA di ogni editor, per Ask AI in Home e per la finestra dell'agente.
- Per un'abilità attiva, scegli **Decide l'IA** o **Solo se richiamata**. All'inizio è impostata su Decide l'IA. Con Solo se richiamata, l'abilità viene usata solo quando la richiami tu. Per un'abilità disattivata la scelta resta visibile, attenuata, così puoi impostarla prima di riattivarla.
- Abilità di provenienze diverse possono avere lo stesso nome. L'etichetta della provenienza su ogni riga permette di distinguerle. Quando due abilità con lo stesso nome sono entrambe attive, solo una compare nell’elenco `/` e viene usata: la prima nell’ordine Le mie abilità, Integrate, Cartella abilità di Claude, Cartella abilità di Codex, Plugin di Claude. La riga dell’altra indica quale abilità viene usata al suo posto.
- Il menu delle altre azioni contiene **Vedi contenuto**, **Modifica** (solo per le mie abilità), **Esporta (zip)** (solo per le mie abilità) e **Apri cartella**. Le abilità integrate non hanno **Apri cartella**. **Dove si usa** apre direttamente il punto in cui si scelgono gli editor in cui l’abilità viene usata.
- Le mie abilità si trovano nella cartella `~/.ieumoffice/skills`. In Windows è `C:\Users\<nome utente>\.ieumoffice\skills`. **Apri cartella**, nel menu delle altre azioni, apre la cartella dell’abilità.
- **Sposta nel cestino** sposta una delle mie abilità nel cestino del sistema, da cui puoi ripristinarla. Se un'abilità con lo stesso nome di un'altra fonte è disattivata, la conferma mostra una casella spuntata per riattivarla. Togli la spunta per lasciarla disattivata.
- Un'abilità integrata non si elimina, si nasconde: scegli **Nascondi**. **Mostra di nuovo** in fondo all'elenco la riporta com'era all'inizio.
- Per cambiare un'abilità integrata o una che viene da un altro programma, scegli **Copia nelle mie abilità**. La copia compare tra le mie abilità e l'originale viene disattivato.
- Se esporti un'abilità con un modello, nello zip finisce anche il documento modello. Prima di esportarla, controlla che il documento non contenga dati personali.
- **Esporta più abilità**, in cima alla pagina, mette le abilità che selezioni in un unico file zip, una cartella per abilità. Chi riceve lo zip lo aggiunge come qualsiasi zip di abilità e può scegliere quali delle sue abilità installare.

## Aggiungere un'abilità

1. In **Impostazioni ▸ Abilità**, fai clic su **Aggiungi**.
2. Scegli **Da una cartella**, **Da un file zip**, **Da testo incollato** o **Da un link GitHub**. Per il testo incollato, incolla l'intero `SKILL.md` dalla sua prima riga `---` e fai clic su **Anteprima**. Per GitHub, inserisci l'indirizzo di un repository pubblico, `owner/repo` oppure la pagina di un'abilità su skills.sh e fai clic su **Cerca**.
3. Controlla nell'anteprima le abilità trovate. L'anteprima mostra il numero e la dimensione dei file, se ci sono script, gli indirizzi web presenti nel testo, il file della licenza e le righe da leggere prima di installare. **Vedi contenuto**, sotto un'abilità, apre il testo del suo `SKILL.md` e i suoi file di testo, così puoi leggerli prima di installare.
4. Spunta solo le abilità da installare e fai clic su **Installa**. Le abilità installate partono attive.

Sotto l'anteprima compare sempre: «Installa abilità solo da fonti affidabili. Un'abilità dà istruzioni all'IA e nella finestra dell'agente può eseguire script». Prima di installare un'abilità di provenienza sconosciuta, leggila.

- Se tra le mie abilità ce n'è già una con lo stesso nome, scegli **Sostituisci** o **Salta** su quella riga. **Sostituisci** conserva le impostazioni dell'abilità: attiva o no, Decide l'IA / Solo se richiamata e dove si usa.
- Puoi anche trascinare il file zip di un'abilità o un file `SKILL.md` su qualsiasi finestra di GenOffice. Si apre **Impostazioni ▸ Abilità** con la stessa anteprima. Uno zip conta come abilità quando `SKILL.md` si trova al suo livello principale o ogni cartella di primo livello ne contiene uno; con qualsiasi altro zip trascinato da solo, **Impostazioni ▸ Abilità** mostra "Nessuna abilità trovata". Un file `SKILL.md` arriva da solo: metti in uno zip un'abilità con altri file.
- **Righe da leggere prima di installare**: sono righe che chiedono all'IA di ignorare le istruzioni precedenti, di nasconderti qualcosa o di prendere istruzioni da un indirizzo esterno, e percorsi `../` che puntano fuori dalla cartella dell'abilità. Per ognuna sono indicati il file e la riga. Non bloccano l'installazione, e un'abilità senza righe di questo tipo non è per questo sicura.
- Quando scarica da GitHub, GenOffice si collega solo a `github.com`, `api.github.com` e `codeload.github.com` e non invia alcun dato di accesso. Se l'archivio è troppo grande o non supera i controlli di sicurezza, non viene installato nulla.
- La pagina di un'abilità su skills.sh (`https://skills.sh/owner/repo/skill`) viene letta come quell'abilità nel repository GitHub `owner/repo`. GenOffice non si collega a skills.sh.
- **Nuova abilità** apre un editor vuoto in cui scrivi tu nome, descrizione e istruzioni. Il campo **Titolo**, in alto, accetta un titolo in qualsiasi lingua; il nome viene compilato a partire dal titolo e puoi cambiarlo. Se un’abilità attiva di un’altra origine ha lo stesso nome, ti viene chiesto prima di salvare, e salvando quell’abilità viene disattivata. Se il titolo non contiene lettere latine né cifre, il nome viene compilato con `skill-` seguito da alcuni caratteri. Il nome è ciò che usano gli altri programmi e la chiamata con `/`, quindi può restare così.

## Cercare aggiornamenti

- Per un'abilità installata da GitHub, **Cerca aggiornamenti** nel menu delle altre azioni controlla se c'è un contenuto nuovo. GitHub viene contattato solo quando fai clic.
- Se non è cambiato nulla, compare «Aggiornata». Se qualcosa è cambiato, esamina i file modificati e l'anteprima, poi fai clic su **Aggiorna**.
- Se hai modificato l'abilità dopo averla installata, compare anche «Le tue modifiche andranno perse».
- L'aggiornamento conserva lo stato attivo/disattivo dell'abilità, la scelta tra Decide l'IA e Solo se richiamata e dove si usa.

## Tornare a una versione precedente

Quando modifichi una delle tue abilità, ne installi un’altra con lo stesso nome al suo posto o la aggiorni, la versione di prima viene conservata. Non finisce nel cestino.

- **Versioni precedenti**, in fondo a **Vedi contenuto** o a **Modifica**, elenca le versioni conservate, dalla più recente, con quando e perché è stata conservata ciascuna e la sua dimensione.
- **Vedi differenze** mostra quali righe di `SKILL.md` tornerebbero, quali sparirebbero e quali altri file cambierebbero.
- **Torna a questa versione** rimette i file di quella versione esattamente com’erano. Anche la versione attuale viene conservata, quindi puoi tornarci. Se l’abilità è attiva e quando viene usata restano come li hai impostati.
- Le versioni conservate restano finché non le elimini. **Elimina** ne elimina una definitivamente.
- Le versioni si trovano nella cartella `~/.ieumoffice/skill-history`. **Sposta nel cestino** su un’abilità sposta nel cestino anche le sue versioni conservate.

## Richiamare un'abilità nel pannello IA

1. Digita `/` o `$` all'inizio della casella di input dell'IA o subito dopo uno spazio. Compare l'elenco delle abilità attive.
2. Continua a scrivere per restringere l'elenco. Per esempio, `/meet` trova `meeting-minutes`. Funzionano anche le parole della descrizione, quindi va bene anche `/verb`.
3. Scegline una con i tasti freccia e premi Invio o Tab. L'abilità diventa un chip sopra la casella di input.
4. Scrivi che cosa vuoi e invia. GenOffice aggiunge alla richiesta il contenuto dell'abilità.

- Nel pannello IA di Excel, `$` apre l'elenco solo all'inizio della casella di input, così non intralcia gli indirizzi di cella come `$A$1`.
- Puoi aggiungere più chip e toglierne uno con ×. Esc chiude solo l'elenco, non interrompe un'esecuzione dell'IA.
- **Gestisci abilità…** in fondo all'elenco apre **Impostazioni ▸ Abilità**.
- I chip restano sul messaggio inviato e nella chat salvata. Se riapri una chat e invii di nuovo, il contenuto attuale dell'abilità viene riletto. Un'abilità rimossa o disattivata nel frattempo appare sul suo chip come «Non disponibile».
- Se il testo delle abilità da allegare è troppo lungo, compare «Le abilità sono troppo grandi per essere inviate insieme» e non viene inviato nulla.

## Abilità che l'IA usa da sola

- Delle abilità attive impostate su Decide l'IA, nomi e descrizioni vengono passati all'IA come elenco. Quando una si adatta alla richiesta, l'IA ne prende il contenuto e la usa.
- Quando l'IA usa un'abilità, nella chat compare «Abilità 〈nome〉 usata».
- L'IA decide in base alla descrizione se usare un'abilità. Una descrizione che dice in quali casi l'abilità va usata la aiuta a scegliere bene.

## Creare un'abilità chiedendola

1. Nel pannello IA, scrivi per esempio «Salva come abilità quello che abbiamo appena fatto» oppure «Crea un'abilità che scriva i rapporti nello stile della nostra organizzazione».
2. L'IA individua i passaggi e le regole che vale la pena ripetere e mostra una scheda **Nuova abilità**. I valori usati solo questa volta, come nomi e date, restano fuori dalle istruzioni.
3. Controlla e correggi sulla scheda nome, descrizione e istruzioni. Il nome è quello che compare nell'elenco delle abilità e che scrivi dopo `/`: lettere inglesi minuscole, cifre e trattini. Il campo **Titolo**, sopra il nome, contiene il titolo mostrato nell’elenco, in qualsiasi lingua.
4. Fai clic su **Salva**. La nuova abilità viene aggiunta alle mie abilità, viene attivata e compare subito nell'elenco di `/`.

- Nessun file viene scritto finché non fai clic su **Salva**. Se fai clic su **Annulla**, la chat la conserva solo come «Proposta di abilità non salvata».
- Puoi anche chiedere di cambiare un'abilità esistente, per esempio «Cambia l'abilità dei verbali come facciamo noi». In quel caso la scheda si intitola **Modifica abilità**. Una delle mie abilità viene sovrascritta con **Sostituisci**; un'abilità integrata o di un altro programma viene salvata come copia tra le mie abilità e l'originale viene disattivato.

## Scegliere dove si usa una skill

Una skill adatta a un solo tipo di documento, come curare l’aspetto delle diapositive o riordinare un foglio di calcolo, può comparire solo nel pannello IA di quell’editor. Negli altri editor l’elenco `/` e l’elenco delle skill che l’IA usa da sola si accorciano, e l’IA sceglie più spesso la skill giusta.

- Per una delle mie skill, apri **Modifica** e scegli **Tutti gli editor** o **Solo questi editor** in **Dove si usa**. Gli editor scelti vengono scritti nel file della skill e la seguono quando la esporti o la porti in un altro programma. **Solo questi editor** parte senza alcun editor selezionato; **Seleziona tutti** e **Deseleziona tutti** li cambiano tutti in una volta.
- Per una skill integrata o di un altro programma, cambialo in **Dove si usa** dentro **Vedi contenuto**. La scelta resta solo nelle impostazioni di questo PC; il file della skill non cambia.
- Una skill che non si usa in tutti gli editor lo indica nella sua riga, per esempio "Usata in: Presentazione".
- Quando l’IA crea una skill adatta a un solo formato, propone anche dove usarla; altrimenti lascia tutti gli editor. Puoi cambiarlo in **Dove si usa** sulla scheda prima di salvare.
- Chiedi all’IA nella Home e la finestra dell’agente usano tutte le skill attive, ovunque siano impostate.

## Aggiungere un documento come modello

Quando crei un'abilità nel pannello IA di un editor, il documento attuale può accompagnarla come modello. Spunta **Salva anche questo documento come modello** sulla scheda e il pulsante si sdoppia.

- **Crea un modello vuoto**: una copia del documento si apre in una nuova scheda, «Anteprima del modello - 〈titolo〉», e l'IA di quella scheda svuota i valori compilati come nomi, date e dati personali. Esamina la scheda, cambia altro a mano, poi fai clic su **Salva questa scheda come modello**; la scheda così com'è in quel momento diventa il modello.
- **Salva il documento così com’è**: salva come modello il documento attuale senza modifiche. Se il documento ha parti che hai nascosto all'IA, questo pulsante è bloccato, così il contenuto nascosto non finisce nel modello tale e quale.
- Il modello è conservato come copia del documento nella cartella dell'abilità. Il documento originale non cambia.

## Usare un'abilità con un modello

- Un'abilità con un modello mostra **Con modello** nell'elenco.
- Richiamala come chip e invia: una copia del modello si apre come nuovo documento senza titolo e l'IA di quella scheda prosegue con la tua richiesta. Nel pannello di partenza restano «Si lavora con il modello in una nuova scheda» e **Vai alla scheda**.
- Quando l'IA sceglie da sola un'abilità con modello, nessuna scheda si apre subito. La chat mostra invece il pulsante **Apri un nuovo documento da questo modello**.
- Se la richiami in un documento che ha già dei contenuti, chiede dove lavorare invece di aprire subito una scheda. **Farlo in questo documento** modifica il documento attuale secondo la skill, senza nuova scheda (il file del modello non viene aperto). **Nuovo documento dal modello (allega questo)** apre la copia del modello in una nuova scheda e invia il documento attuale al pannello IA di quella scheda come allegato. Per allegarlo, il documento attuale deve essere salvato. Se non è mai stato salvato o ha modifiche non salvate, il pannello lo dice, e **Apri senza allegare** apre la copia senza di esso. Anche il pulsante che compare quando l’IA usa da sola una skill con modello allega un documento con contenuti. Gli editor Markdown e PDF non accettano allegati, quindi a un modello che si apre lì non viene allegato nulla.
- Di solito scegli dove va il nuovo documento la prima volta che lo salvi. Gli editor Markdown e HTML salvano come sempre nella cartella predefinita. Il file modello resta com'era.

## Abilità con script

- Nel pannello IA normale e in Ask AI in Home, gli script di un'abilità non vengono mai eseguiti. All'IA arriva solo il testo dell'abilità.
- Un'abilità con script mostra **Con script · funziona del tutto nella finestra dell'agente**, e quando la aggiungi come chip compare «Gli script di questa abilità non vengono eseguiti nel pannello IA normale». L'invio non viene bloccato.
- `hangeul-gosu` non mostra questa etichetta, e l’avviso non compare nel pannello IA dell’editor Hangul. Lì l’app crea il documento da sola con il Python incluso.
- Per usare anche gli script, richiama l'abilità nella finestra dell'agente. Vedi [Modalità agente](help://agent-mode).

## Abilità integrate

| Abilità                       | Che cosa fa                                                                                                                                                                                                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meeting-minutes`             | Trasforma gli appunti di una riunione in un verbale con le decisioni e le attività da svolgere                                                                                                                                                                                                                                    |
| `internal-comms`              | Scrive avvisi, newsletter, aggiornamenti sull'avanzamento, FAQ e altri testi interni                                                                                                                                                                                                                                              |
| `humanizer`                   | Trova le espressioni che sembrano scritte da un'IA e le rende naturali                                                                                                                                                                                                                                                            |
| `copy-editing`                | Rilegge un testo in inglese già scritto e lo rende più chiaro e conciso                                                                                                                                                                                                                                                           |
| `find-skills`                 | Trova nella finestra dell'agente le abilità che ti servono e ne propone l'installazione                                                                                                                                                                                                                                           |
| `administration-report`       | Allinea una relazione alle linee guida del Ministero dell'Interno coreano: frasi discorsive, numerazione standard, caratteri disponibili ovunque, tabelle semplici                                                                                                                                                                |
| `administration-report-draft` | Scrive una relazione amministrativa da zero nel formato del ministero: sezioni, numerazione Ⅰ·1·가, frasi discorsive, titoli delle tabelle e caratteri disponibili                                                                                                                                                                |
| `docx`                        | Funziona solo nella finestra dell’agente. Esegue script per creare, modificare e leggere file .docx nella cartella del progetto. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come LibreOffice o pandoc                                                                |
| `pptx`                        | Funziona solo nella finestra dell’agente. Esegue script per creare, modificare e leggere file .pptx nella cartella del progetto. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come LibreOffice o Poppler                                                               |
| `xlsx`                        | Funziona solo nella finestra dell’agente. Esegue script per creare e modificare file .xlsx nella cartella del progetto e ricalcolarne le formule. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come LibreOffice                                                        |
| `pdf`                         | Funziona solo nella finestra dell’agente. Esegue script per leggere, unire e dividere file .pdf nella cartella del progetto e compilare moduli. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come Poppler o qpdf                                                       |
| `hangeul-gosu`                | Crea documenti Hangul (.hwpx) con un'impaginazione curata: relazioni, piani, lettere ufficiali, avvisi, notiziari e schede di attività. Compila anche i moduli ricevuti e controlla testo, numeri e stampa. Tutto ciò che serve è incluso nell'app, quindi non c'è altro da installare                                            |
| `hwp-document`                | Scrive da zero un nuovo documento .hwp o .hwpx: sceglie la struttura per relazione, piano, avviso, lettera ufficiale o verbale, scrive nello stile del documento e controlla il risultato                                                                                                                                         |
| `hwp-worksheet`               | Crea in un documento Hangul una verifica formativa, una scheda di lavoro o un quiz: domande legate agli obiettivi di apprendimento, distrattori che rivelano gli errori di comprensione, un layout A4 con riga per il nome e righe per le risposte, e una pagina di soluzioni che spiega ogni scelta sbagliata                    |
| `school-documents`            | Scrive in un documento Hangul i documenti amministrativi di una scuola (bozze e lettere ufficiali, piani, comunicazioni ai genitori, relazioni sui risultati, verbali): chiede i fatti necessari, lascia le incognite come ○○, scrive date, orari, importi e allegati secondo le regole ufficiali e verifica i conti del bilancio |
| `mindmap`                     | Costruisce una mappa mentale da un argomento o da materiali: da tre a sette rami principali equilibrati, titoli brevi con i dettagli nelle note e un controllo della struttura alla fine                                                                                                                                          |
| `diagram`                     | Disegna un diagramma chiaro: sceglie il tipo adatto, mantiene una sola direzione, etichette brevi e pochi colori, e controlla sovrapposizioni e forme isolate                                                                                                                                                                     |
| `html-document`               | Crea un documento HTML piacevole da leggere a schermo e pulito in stampa: stabilisce prima lettore, lunghezza e carta, poi controlla le pagine e il contenuto                                                                                                                                                                     |

`copy-editing` è pensata per testi di marketing in inglese. `find-skills` funziona solo nella finestra dell'agente. In **Vedi contenuto** di un’abilità integrata la descrizione è nella lingua dell’interfaccia, mentre le istruzioni sono il testo dato all’IA, mostrato così com’è (in inglese). `docx`, `pptx`, `xlsx` e `pdf` funzionano solo nella finestra dell’agente; eseguono script con il Python e i pacchetti inclusi nell’app, e per alcuni passaggi su questo PC servono programmi come LibreOffice, pandoc o Poppler. `hwp-document`, `mindmap`, `diagram` e `html-document` si usano ciascuno solo nell’editor per cui sono scritti. `hangeul-gosu` crea documenti Hangul nel pannello IA dell’editor Hangul e nella finestra dell’agente. Tutto ciò che serve è incluso nell’app, quindi non c’è altro da installare. Le precedenti competenze Hangul `hwp-document`, `hwp-worksheet`, `school-documents` e `hwp-official-prose` sono confluite in essa e non compaiono più nell’elenco; ricompaiono solo quando l’app non può usare il Python che include. Nell’editor Hangul anche `administration-report` e `administration-report-draft` le lasciano il posto. Le prove d’esame si fanno ancora con `hwp-exam-paper`. Se disattivi o nascondi `hangeul-gosu`, nell’editor Hangul tornano anche le vecchie skill Hangul e le due skill amministrative.

## Nella finestra dell'agente

- La finestra dell'agente segue le stesse impostazioni di attivazione di **Impostazioni ▸ Abilità**, e nella sua casella di input richiami le abilità con `/` o `$` allo stesso modo.
- Le abilità che si trovano in `.claude/skills` e `.agents/skills` della cartella del progetto vengono usate in quella sessione senza doverle attivare.
- L'elenco delle abilità viene fissato all'avvio della sessione. Se attivi o disattivi abilità durante una sessione, compare «Le abilità modificate valgono dalla prossima sessione».
- Quando l'agente crea un'abilità, nella finestra compare la stessa scheda. Per il modello, scegli tra i documenti aperti nelle schede e i file della cartella del progetto.
- Quando l'agente trova un'abilità che vale la pena installare, compare una proposta di installazione. Aprila con **Apri anteprima** e fai clic tu stesso su **Installa**; altrimenti non viene installato nulla. Un'abilità installata è disponibile dalla sessione successiva.
