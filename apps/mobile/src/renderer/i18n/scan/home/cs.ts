import type { zh } from './zh'

export const cs = {
  scanHomeActionDocument: 'Dokument',
  scanHomeActionBook: 'Kniha',
  scanHomeActionPhotos: 'Importovat z fotek',
  scanHomeDraftsHeading: 'Rozpracované skeny',
  scanHomeDraftPages: '{n} str.',
  scanHomeDraftExported: 'Exportováno',
  scanHomeDraftMenu: 'Nabídka pro {name}',
  scanHomeDraftDelete: 'Smazat',
  scanHomeDraftDeleteConfirm: 'Trvale smazat „{name}“? Tuto akci nelze vrátit zpět.',
  scanHomeDraftDeletedToast: 'Sada skenů byla smazána.',
  scanHomeEmptyTitle: 'Žádné rozpracované skeny.',
  scanHomeEmptyBody:
    'Spusťte skenování dokumentu nebo importujte fotky výše a vaše práce zde zůstane uložená.',
  scanHomeMlKitDeclinedHint:
    'Upozornění skeneru Google bylo odmítnuto: Dokument importuje fotky a rozpoznávání textu je vypnuté.',
  scanStorageTitle: 'Rozpracované skeny',
  scanStorageSummary: '{count} sad · {size}',
  scanStorageDeleteAll: 'Smazat vše',
  scanStorageDeleteAllAria: 'Smazat všechny rozpracované skeny',
  scanStorageDeleteAllTitle: 'Smazat všechny rozpracované skeny?',
  scanStorageDeleteAllBody:
    'Trvale smaže {count} uložených sad skenů ({size}). Tuto akci nelze vrátit zpět.',
  scanShortcutDisabledToast:
    'Chcete-li používat skenování dokumentů, zapněte v Nastavení Nástroje PDF.',
  scanHomeDraftDeleteBusy: 'Sadu skenů, která je otevřená nebo se právě snímá, nelze smazat.',
  scanStorageDeleteAllPartial: 'Uvolněno {size}. Ponecháno {remaining} používaných sad.',
  scanStorageDeleteAllBusy: 'Nelze smazat {remaining} sad skenů, které se právě používají.',
} as const satisfies Record<keyof typeof zh, string>
