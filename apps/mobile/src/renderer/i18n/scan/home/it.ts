import type { zh } from './zh'

export const it = {
  scanHomeActionDocument: 'Documento',
  scanHomeActionBook: 'Libro',
  scanHomeActionPhotos: 'Importa da foto',
  scanHomeDraftsHeading: 'Scansioni in corso',
  scanHomeDraftPages: '{n} pagine',
  scanHomeDraftExported: 'Esportato',
  scanHomeDraftMenu: 'Menu per {name}',
  scanHomeDraftDelete: 'Elimina',
  scanHomeDraftDeleteConfirm:
    'Eliminare definitivamente "{name}"? Questa azione non può essere annullata.',
  scanHomeDraftDeletedToast: 'Gruppo di scansione eliminato.',
  scanHomeEmptyTitle: 'Nessuna scansione in corso.',
  scanHomeEmptyBody:
    'Avvia una scansione o importa foto qui sopra: il tuo lavoro resterà salvato qui.',
  scanHomeMlKitDeclinedHint:
    'Avviso dello scanner Google rifiutato: Documento importa foto e il riconoscimento del testo è disattivato.',
  scanStorageTitle: 'Scansioni in corso',
  scanStorageSummary: '{count} gruppi · {size}',
  scanStorageDeleteAll: 'Elimina tutto',
  scanStorageDeleteAllAria: 'Elimina tutte le scansioni in corso',
  scanStorageDeleteAllTitle: 'Eliminare tutte le scansioni in corso?',
  scanStorageDeleteAllBody:
    'Elimina definitivamente {count} gruppi di scansione salvati ({size}). Questa azione non può essere annullata.',
  scanShortcutDisabledToast:
    'Attiva Strumenti PDF nelle Impostazioni per usare la scansione documenti.',
  scanHomeDraftDeleteBusy: 'Impossibile eliminare un gruppo di scansioni aperto o in acquisizione.',
  scanStorageDeleteAllPartial: 'Liberati {size}. Mantenuti {remaining} gruppi in uso.',
  scanStorageDeleteAllBusy:
    'Impossibile eliminare {remaining} gruppi di scansioni attualmente in uso.',
} as const satisfies Record<keyof typeof zh, string>
