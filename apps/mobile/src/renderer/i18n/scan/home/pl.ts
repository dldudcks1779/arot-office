import type { zh } from './zh'

export const pl = {
  scanHomeActionDocument: 'Dokument',
  scanHomeActionBook: 'Książka',
  scanHomeActionPhotos: 'Importuj ze zdjęć',
  scanHomeDraftsHeading: 'Skany w toku',
  scanHomeDraftPages: '{n} str.',
  scanHomeDraftExported: 'Wyeksportowano',
  scanHomeDraftMenu: 'Menu dla {name}',
  scanHomeDraftDelete: 'Usuń',
  scanHomeDraftDeleteConfirm: 'Trwale usunąć „{name}”? Tej operacji nie można cofnąć.',
  scanHomeDraftDeletedToast: 'Usunięto pakiet skanów.',
  scanHomeEmptyTitle: 'Brak skanów w toku.',
  scanHomeEmptyBody:
    'Rozpocznij skanowanie dokumentu lub zaimportuj zdjęcia powyżej, a postęp zostanie zapisany tutaj.',
  scanHomeMlKitDeclinedHint:
    'Odrzucono powiadomienie skanera Google: Dokument importuje zdjęcia, a rozpoznawanie tekstu jest wyłączone.',
  scanStorageTitle: 'Skany w toku',
  scanStorageSummary: '{count} pak. · {size}',
  scanStorageDeleteAll: 'Usuń wszystko',
  scanStorageDeleteAllAria: 'Usuń wszystkie skany w toku',
  scanStorageDeleteAllTitle: 'Usunąć wszystkie skany w toku?',
  scanStorageDeleteAllBody:
    'Trwale usunie {count} zapisanych pakietów skanów ({size}). Tej operacji nie można cofnąć.',
  scanShortcutDisabledToast: 'Włącz Narzędzia PDF w Ustawieniach, aby skanować dokumenty.',
  scanHomeDraftDeleteBusy:
    'Nie można usunąć pakietu skanów, który jest otwarty lub w trakcie przechwytywania.',
  scanStorageDeleteAllPartial: 'Zwolniono {size}. Pozostawiono {remaining} używane pakiety.',
  scanStorageDeleteAllBusy: 'Nie można usunąć {remaining} pakietów skanów, które są w użyciu.',
} as const satisfies Record<keyof typeof zh, string>
