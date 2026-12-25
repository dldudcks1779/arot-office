import type { zh } from './zh'

export const de = {
  scanHomeActionDocument: 'Dokument',
  scanHomeActionBook: 'Buch',
  scanHomeActionPhotos: 'Aus Fotos importieren',
  scanHomeDraftsHeading: 'Laufende Scans',
  scanHomeDraftPages: '{n} Seiten',
  scanHomeDraftExported: 'Exportiert',
  scanHomeDraftMenu: 'Menü für {name}',
  scanHomeDraftDelete: 'Löschen',
  scanHomeDraftDeleteConfirm:
    '„{name}“ dauerhaft löschen? Dies kann nicht rückgängig gemacht werden.',
  scanHomeDraftDeletedToast: 'Scan-Stapel gelöscht.',
  scanHomeEmptyTitle: 'Keine laufenden Scans.',
  scanHomeEmptyBody:
    'Starten Sie oben einen Dokumentenscan oder importieren Sie Fotos – Ihre Entwürfe bleiben hier.',
  scanHomeMlKitDeclinedHint:
    'Google-Scanner-Hinweis abgelehnt: Dokument importiert Fotos und die Texterkennung ist deaktiviert.',
  scanStorageTitle: 'Laufende Scans',
  scanStorageSummary: '{count} Stapel · {size}',
  scanStorageDeleteAll: 'Alle löschen',
  scanStorageDeleteAllAria: 'Alle laufenden Scans löschen',
  scanStorageDeleteAllTitle: 'Alle laufenden Scans löschen?',
  scanStorageDeleteAllBody:
    'Löscht {count} gespeicherte Scan-Stapel ({size}) dauerhaft. Dies kann nicht rückgängig gemacht werden.',
  scanShortcutDisabledToast:
    'Aktiviere PDF-Werkzeuge in den Einstellungen, um Dokumente zu scannen.',
  scanHomeDraftDeleteBusy:
    'Ein geöffneter oder gerade aufnehmender Scan-Stapel kann nicht gelöscht werden.',
  scanStorageDeleteAllPartial:
    '{size} freigegeben. {remaining} verwendete Scan-Stapel wurden behalten.',
  scanStorageDeleteAllBusy:
    '{remaining} derzeit verwendete Scan-Stapel können nicht gelöscht werden.',
} as const satisfies Record<keyof typeof zh, string>
