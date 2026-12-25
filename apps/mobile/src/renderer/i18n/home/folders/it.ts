import type { zh } from './zh'

export const it = {
  homeFolderListLabel: 'Cartelle collegate',
  homeFolderEmptyTitle: 'Nessuna cartella collegata',
  homeFolderEmptyBody:
    'Collega una cartella che usi spesso: i suoi documenti e le sue immagini appariranno qui.',
  homeFolderLink: 'Aggiungi cartella',
  homeFolderRelink: 'Ricollega',
  homeFolderRelinkNamed: 'Ricollega {name}',
  homeFolderOk: 'Collegata',
  homeFolderLostRevoked: "L'autorizzazione per questa cartella è andata persa. Ricollegala.",
  homeFolderLostMissing:
    "Questa cartella non si trova. Se l'hai spostata o eliminata, ricollegala.",
  homeFolderLost: 'Impossibile accedere alla cartella. Collegala di nuovo.',
  homeFolderMenu: 'Menu di {name}',
  homeFolderRemove: 'Rimuovi',
  homeFolderRemoveTitle: 'Rimuovere la cartella «{name}»?',
  homeFolderRemoveBody:
    'Verranno rimosse anche le {count} voci recenti e preferite dei file di questa cartella. I file restano dove sono.',
  homeFolderRemoved: 'Cartella rimossa.',
  homeFolderBack: 'Cartella superiore',
  homeFolderPath: 'Cartella attuale',
  homeFolderSubfolder: 'Cartella',
  homeFolderInsideEmpty: 'In questa cartella non ci sono documenti o immagini da aprire.',
  homeDeviceDocsTitle: 'Documenti sul dispositivo',
  homeDeviceDocsRowMeta: 'Tutti i documenti del telefono in un elenco',
  homeDeviceDocsAskBody:
    'Trova automaticamente i documenti HWP, Word, Excel, PDF e altri su questo telefono e li raccoglie qui.',
  homeDeviceDocsAskPrivacy:
    'Un documento viene letto solo quando lo apri e niente viene inviato altrove. Tutto continua a funzionare anche senza questo permesso.',
  homeDeviceDocsAllow: 'Consenti',
  homeDeviceDocsAllowHint:
    "Nella pagina delle impostazioni che si apre, attiva l'accesso a tutti i file per questa app, poi torna qui.",
  homeDeviceDocsNotGranted: 'Non ancora consentito. Tocca di nuovo quando ti serve.',
  homeDeviceDocsBack: 'Torna alle cartelle',
  homeDeviceDocsLoading: 'Ricerca dei documenti',
  homeDeviceDocsFailed: "Impossibile ottenere l'elenco dei documenti.",
  homeDeviceDocsRetry: 'Cerca di nuovo',
  homeDeviceDocsEmpty: 'Su questo dispositivo non sono stati trovati documenti apribili.',
  homeDeviceDocsSearch: 'Cerca per nome del documento',
  homeDeviceDocsKinds: 'Tipo di documento',
  homeDeviceDocsKindAll: 'Tutti',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Altri',
  homeDeviceDocsCount: '{count} documenti',
  homeDeviceDocsNoMatch: 'Nessun documento corrisponde.',
  homeDeviceDocsMore: 'Mostra altri {count}',
  homeDeviceDocsOpenFailed:
    "Impossibile aprire il documento. Potrebbe essere stato eliminato, oppure l'accesso a tutti i file è disattivato.",
} as const satisfies Record<keyof typeof zh, string>
