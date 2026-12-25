import type { zh } from './zh'

export const nl = {
  scanHomeActionDocument: 'Document',
  scanHomeActionBook: 'Boek',
  scanHomeActionPhotos: 'Importeren uit foto’s',
  scanHomeDraftsHeading: 'Lopende scans',
  scanHomeDraftPages: '{n} pagina’s',
  scanHomeDraftExported: 'Geëxporteerd',
  scanHomeDraftMenu: 'Menu voor {name}',
  scanHomeDraftDelete: 'Verwijderen',
  scanHomeDraftDeleteConfirm:
    '"{name}" definitief verwijderen? Dit kan niet ongedaan worden gemaakt.',
  scanHomeDraftDeletedToast: 'Scanbundel verwijderd.',
  scanHomeEmptyTitle: 'Geen lopende scans.',
  scanHomeEmptyBody:
    'Start hierboven een documentscan of importeer foto’s; je voortgang blijft hier bewaard.',
  scanHomeMlKitDeclinedHint:
    'Melding van Google-scanner geweigerd: Document importeert foto’s en tekstherkenning staat uit.',
  scanStorageTitle: 'Lopende scans',
  scanStorageSummary: '{count} bundels · {size}',
  scanStorageDeleteAll: 'Alles verwijderen',
  scanStorageDeleteAllAria: 'Alle lopende scans verwijderen',
  scanStorageDeleteAllTitle: 'Alle lopende scans verwijderen?',
  scanStorageDeleteAllBody:
    'Verwijdert {count} opgeslagen scanbundels ({size}) definitief. Dit kan niet ongedaan worden gemaakt.',
  scanShortcutDisabledToast:
    'Schakel PDF-hulpmiddelen in via Instellingen om documenten te scannen.',
  scanHomeDraftDeleteBusy:
    'Een geopende scanbundel of een bundel die wordt vastgelegd kan niet worden verwijderd.',
  scanStorageDeleteAllPartial: '{size} vrijgemaakt. {remaining} bundels in gebruik zijn bewaard.',
  scanStorageDeleteAllBusy:
    '{remaining} scanbundels die in gebruik zijn kunnen niet worden verwijderd.',
} as const satisfies Record<keyof typeof zh, string>
