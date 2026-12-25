import type { zh } from './zh'

export const it = {
  homeRunSaveAsReceived: 'Questo file è stato ricevuto. Il salvataggio creerà un nuovo file.',
  homeRunEditorOffTitle: 'L’editor {name} è disattivato',
  homeRunEditorOffBody:
    'Attivalo per aprire questo file. Puoi disattivarlo di nuovo nelle Impostazioni.',
  homeRunEditorOffConfirm: 'Attiva e apri',
  homeRunReceiveTitle: 'File ricevuti',
  homeRunReceiveCount: '{count} file',
  homeRunReceiveClose: 'Chiudi i file ricevuti',
  homeRunReceiveOpen: 'Apri',
  homeRunReceivePdfOff: 'Gli strumenti PDF sono disattivati',
  homeRunReceivePdfOn: 'Attiva e continua',
  homeRunNext: 'Avanti',
  homeRunSkip: 'Salta',
  homeHelpAccessTitle: 'Autorizzazioni e accesso',
  homeAccessFiles: 'File',
  homeAccessFilesBody:
    'L’app apre solo i file che scegli, condividi con l’app o apri da una cartella collegata.',
  homeAccessFolders: 'Cartelle',
  homeAccessFoldersBody: 'La scheda Cartelle mostra solo le cartelle che colleghi.',
  homeAccessCamera: 'Fotocamera',
  homeAccessCameraAndroid:
    'Quando acquisisci con [Documento], lo scanner di Google usa la fotocamera nella sua schermata. La prima volta che usi [Libro], GenOffice chiede l’autorizzazione alla fotocamera. Le foto scattate non lasciano mai il tuo dispositivo.',
  homeAccessCameraIos:
    'La fotocamera viene usata quando scansioni documenti. iOS può chiedere l’autorizzazione alla fotocamera alla prima scansione. Le foto scattate non lasciano mai il tuo dispositivo.',
  homeAccessCameraBody: 'La fotocamera viene usata per scansionare i documenti.',
  homeAccessInternetBody:
    'L’app si connette quando usi l’IA o apri un file HTML con contenuti online. Chiede anche allo store delle app se c’è una nuova versione; puoi disattivarlo nelle impostazioni.',
  homeAccessInternetAndroid:
    'Su Android, Google può scaricare componenti per la scansione e il riconoscimento del testo e riceve dati di utilizzo e diagnostica. I contenuti scansionati rimangono sul dispositivo.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Guida di benvenuto',
  homeRunStart: 'Inizia',
  homeRunTipEditButton: 'Per modificare, tocca [Modifica]',
  homeRunTipFlowView: 'Per adattare il testo allo schermo, tocca [{view}]',
  homeRunTipFirstEdit:
    'Una copia di recupero viene creata automaticamente. L’originale si salva quando tocchi [Fine]',
  homeRunTipFirstKeyboard: 'Cambia il formato del testo con [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Apri e modifica documenti HWP, Word, Excel, PowerPoint, PDF, Markdown e altri in un’unica app.',
  homeRunDocsTitle: 'Documenti che apre',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Leggili e modificali direttamente sul telefono.',
  homeRunDocsPdfTitle: 'PDF: visualizza, modifica, scansiona',
  homeRunDocsPdfBody: 'Aggiungi note e firme, o scansiona la carta in PDF.',
  homeRunDocsMoreTitle: 'Markdown, mappe mentali e altro',
  homeRunDocsMoreBody: 'Apre anche testo, HTML ed e-book (EPUB).',
  homeRunEditTitle: 'Modifica e salva',
  homeRunEditTextTitle: 'Testo e formato',
  homeRunEditTextBody:
    'Tocca [Modifica] per fare cambiamenti e [Aa] per cambiare il formato del testo.',
  homeRunEditTableTitle: 'Tabelle',
  homeRunEditTableBody: 'Inserisci o elimina righe e colonne, unisci o dividi celle.',
  homeRunEditSaveTitle: 'Salvataggio',
  homeRunEditSaveBody:
    'Tocca [Fine] per salvare nel file originale. Mentre modifichi, viene conservata una copia di recupero.',
  homeRunFreeTitle: 'Gratis',
  homeRunFreeAccount: 'Nessun account',
  homeRunFreeAds: 'Nessuna pubblicità',
  homeRunFreePayment: 'Nessun pagamento',
  homeRunFreeBody:
    'Nell’app non c’è niente da comprare. L’IA all’inizio è spenta; se la attivi, usa il tuo abbonamento o la tua chiave.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Tutti i documenti del dispositivo',
  homeAccessDeviceBody:
    'Se lo consenti, l’app trova i documenti sul telefono e li mostra nella scheda Cartelle, in «{section}». I file vengono letti solo quando li apri, e l’elenco resta sul telefono.',
  homeAccessDeviceNote:
    '[Consenti] apre una pagina delle impostazioni di Android. Puoi usare l’app anche senza.',
  homeAccessDeviceAllow: 'Consenti',
  homeAccessDeviceGranted: 'Consentito',
  homeAccessFilesBodyDevice:
    'L’app apre i file che scegli, che condividi con lei o che si trovano in una cartella collegata. Con l’accesso a tutti i documenti, trova anche quelli sul telefono.',
  homeAccessFoldersBodyDevice:
    'La scheda Cartelle mostra le cartelle che colleghi e, se lo consenti, «{section}».',
  homeRunPermTitle: 'Lascia che l’app trovi i tuoi documenti',
  homeRunPermSub: 'Puoi usare l’app anche senza consentirlo.',
  homeRunPermOptional: 'Facoltativo',
  homeRunPermDeviceBody:
    'Raccoglie HWP, Word, Excel e PDF del telefono in «{section}», nella scheda Cartelle. Nulla lascia il telefono.',
  homeRunPermFolderBody: 'Tieni a portata di mano una cartella che usi spesso.',
  homeRunPermMore:
    'Per sapere quando vengono usati la fotocamera e Internet, vai in {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
