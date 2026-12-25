# L'editor HTML

L'editor HTML apre i file .html / .htm con due modalità: **anteprima** (la pagina renderizzata) e **sorgente**.

- **Anteprima**: rendering reale; i fogli di stile e le immagini relativi vengono caricati accanto al file.
- **Ispettore dell'anteprima**: fai clic per selezionare un elemento, doppio clic per modificarne il testo sul posto, elimina dalla barra degli strumenti e Chiedi all'IA sulla selezione.
- **Diapositive**: una pagina di diapositive mostra un elenco di diapositive a sinistra dell'anteprima, disegnato dalla pagina stessa; fai clic su una per mostrarla. Una modifica che ricarica l'anteprima torna alla diapositiva in cui eri, e i tasti digitati nel testo di una diapositiva non la fanno mai avanzare.
- **Modalità sorgente**: modifica l'HTML; ctrl+F per cercare, Sostituisci tutto salva il markup riscritto.
- **Salvataggio**: fedele byte per byte (BOM/CRLF/riga finale preservati); i salvataggi senza modifiche non riscrivono nulla.
- **Zoom**: ctrl+rotellina / pizzicata ridimensiona l'anteprima; ctrl+Z dentro l'anteprima annulla l'ultima modifica.
- **Nascondi all'IA**: in modalità sorgente, clic destro su una selezione — contenuti, valori di attributo, stringhe di script — e il modello vede un segnaposto; la pagina renderizzata non cambia mai (dettagli nel capitolo del pannello IA).

## Modificare le diapositive

L'elenco delle diapositive a sinistra è l'indice della presentazione stessa: ogni miniatura è disegnata dalla pagina e la diapositiva mostrata è evidenziata nell'elenco.

- **Spostarsi tra le diapositive**: fai clic su una miniatura, poi usa i tasti freccia (o Pag su/Pag giù, Home/Fine) per mostrare la diapositiva precedente, successiva, prima o ultima. Il focus segue l'elenco e l'elenco scorre per tenere visibile la miniatura corrente.
- **Aggiungere, copiare ed eliminare**: fai clic destro su una miniatura (o premi Maiusc+F10 o il tasto menu) per Nuova diapositiva, Duplica, Sposta su, Sposta giù ed Elimina. Le stesse azioni hanno i tasti: Ctrl/Cmd+M o Invio aggiunge una diapositiva dopo quella corrente, Ctrl/Cmd+D la duplica, Canc o Backspace la elimina e Ctrl/Cmd+Maiusc+freccia su/giù la sposta. Puoi anche trascinare una miniatura in una nuova posizione; una linea indica dove finirà e Esc annulla il trascinamento. L'ultima diapositiva non può essere eliminata.
- **Spostare una diapositiva ingrandita**: una diapositiva è disegnata alla sua dimensione e ridimensionata per entrare nella finestra. Dopo aver ingrandito, scorri oppure tieni premuta la barra spaziatrice (o il tasto centrale del mouse) e trascina per spostare la vista. Tenendo premuta la barra spaziatrice appare un cursore a mano; un tocco della barra spaziatrice su una pagina normale scorre ancora verso il basso.
- **Modificare testo ed elementi**: fai doppio clic sul testo di una diapositiva per modificarlo sul posto; Invio (o Maiusc+Invio) inserisce un'interruzione di riga (`<br>`). Gli elementi si copiano, tagliano, incollano e duplicano con Ctrl/Cmd+C/X/V/D; senza nulla selezionato, il contenuto incollato va dentro la diapositiva mostrata. Il pannello degli stili si apre come colonna accanto alla diapositiva, quindi non la copre mai.
- **Trovare e annullare**: Ctrl/Cmd+F cerca nel codice e passa alla diapositiva che contiene la corrispondenza; chiudendo la ricerca la vista torna com'era. Annulla e ripristina passano anch'essi alla diapositiva che hanno modificato.
- **Note del relatore**: la striscia sotto la diapositiva contiene le note della diapositiva mostrata. Sono salvate nel posto che la pagina usa per le proprie note (`data-notes` o un elemento `aside.notes`, come la presentazione già impiega) e vengono confermate quando clicchi altrove o premi Ctrl/Cmd+Invio. La striscia si può comprimere e ridimensionare dal bordo superiore.
- **Presentare**: F5 avvia la presentazione a schermo intero dalla diapositiva mostrata, Ctrl+F5 o Maiusc+F5 la presenta nella scheda, e Esc o F5 la termina. I tasti funzionano subito senza prima cliccare sulla diapositiva.

## La barra degli strumenti

Fai clic su un qualsiasi elemento nell'anteprima e sopra di esso compare una barra degli strumenti:

![La barra mobile sopra un elemento selezionato](img/html-toolbar.png)

- **File e cronologia**: Salva, Salva con nome…, Annulla, Ripeti, Trova; l'interruttore **Salvataggio automatico** scrive le modifiche a intervalli regolari.
- commutatore **Anteprima / Sorgente**; **Presenta** mostra la pagina a schermo intero.
- **Formattazione**: grassetto, corsivo, aumento e riduzione della dimensione del carattere; il **pannello degli stili** dell'elemento selezionato (colori e altro).
- **Inserisci**: titolo, paragrafo, tabella, immagine (tramite collegamento), altro.
- **Azioni sull'immagine** (con un'immagine selezionata): ritaglio, **rimuovi sfondo**, sostituisci, blocca proporzioni.
- **Azioni sull'elemento** (con un elemento selezionato nell'ispettore dell'anteprima): elimina, duplica, sposta su/sposta giù.
- **Pulsante AI**: apre il pannello IA; puoi fare domande direttamente sull'elemento selezionato.

## Esportazione

Menu File, tutto locale e tutto chiede dove mettere il risultato:

- **Esporta come Word…** e **Esporta come PDF…** scrivono un vero .docx o .pdf.
- **Esporta come ODT…** scrive un .odt (testo OpenDocument) con la stessa conversione dell'esportazione in Word; se qualcosa cambia o va perso lungo il percorso, vedi l'elenco e confermi prima.
- **Esporta come HTML a file singolo…** scrive un unico .html con le immagini incorporate. Non sovrascriverà il file che avete aperto e vi dice quante immagini non è riuscito a incorporare.

## Inserisci scheletro

Per una pagina vuota, **Inserisci ▸ Inserisci scheletro** scrive un documento minimo in modalità standard:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Ogni parte c'è per una ragione, ed è per questo che è un comando e non qualcosa da digitare:

- il **doctype**, altrimenti l'anteprima funziona in modalità quirks, dove il dimensionamento dei box e il layout delle tabelle seguono regole diverse da quelle che ti aspetti;
- il **`lang`**, altrimenti uno screen reader non ha una lingua in cui leggere la pagina e il browser sceglie un font e un correttore ortografico per la lingua sbagliata;
- il **charset**, altrimenti una pagina di testo non latino può decodificarsi come mojibake.

Un meta viewport è deliberatamente assente: questo documento viene renderizzato in un riquadro desktop senza alcun viewport mobile che ne risenta.

Il `lang` segue la lingua dell'interfaccia dell'app, così lo scheletro che inserisci è quello per cui il tuo tooling è già configurato. Poi puoi modificarlo liberamente.

La voce compare solo in modalità modifica e solo mentre il documento è vuoto — quando c'è contenuto, non c'è nulla _in cui_ inserire uno scheletro.

## Modifica equazione

Scrivi visivamente o modifica LaTeX. Il codice viene salvato nel file HTML per modificarlo in seguito.

Scegli Inserisci equazione nella barra, usa il campo visivo, i modelli o LaTeX e applica. Fai clic su una formula salvata nell’anteprima per modificarla. Per inserirla nel testo, seleziona un paragrafo e disattiva la riga separata; verrà aggiunta alla fine del paragrafo.

Un’espressione che il compositore non gestisce non va persa: la formula conserva il codice LaTeX e mostra il testo grezzo nella pagina, così puoi riaprirla e correggerla.
