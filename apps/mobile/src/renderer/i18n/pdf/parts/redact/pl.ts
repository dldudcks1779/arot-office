import type { zh } from './zh'

export const pl = {
  pdfRedactTitle: 'Trwała redakcja',
  pdfRedactModeGroup: 'Tryb redakcji',
  pdfRedactModeText: 'Tekst',
  pdfRedactModeRect: 'Ramka',
  pdfRedactModeFind: 'Znajdź',
  pdfRedactCount: 'Zaznaczono: {count}',
  pdfRedactCountEmpty: 'Brak zaznaczeń',
  pdfRedactClearAll: 'Wyczyść wszystko',
  pdfRedactApply: 'Zastosuj',
  pdfRedactClose: 'Zamknij redakcję',
  pdfRedactMarkAction: 'Oznacz do usunięcia',
  pdfRedactDeleteMark: 'Usuń oznaczenie',
  pdfRedactMarkLabel: 'Oznaczenie redakcji {index}',
  pdfRedactResizeCorner: 'Zmień rozmiar obszaru',
  pdfRedactTooSmall: 'Narysuj nieco większy obszar.',
  pdfRedactNoTextOnPage:
    'Ta strona nie zawiera tekstu do zaznaczenia. Użyj ramki, aby zakryć treść.',
  pdfRedactCapReached:
    'Jednorazowo można zastosować do 500 obszarów. Zastosuj pierwsze 500, a potem kontynuuj.',
  pdfRedactStructureBlocked:
    'Nie można zmieniać układu stron, gdy istnieją niezastosowane oznaczenia redakcji.',
  pdfRedactFindTitle: 'Znajdź i usuń wszystko',
  pdfRedactFindPlaceholder: 'Wpisz tekst do usunięcia',
  pdfRedactFindRun: 'Szukaj',
  pdfRedactFindMatchCase: 'Wielkość liter',
  pdfRedactFindWholeWord: 'Całe słowo',
  pdfRedactFindScanning: 'Przeszukiwanie dokumentu… ({scanned}/{total})',
  pdfRedactFindStop: 'Zatrzymaj',
  pdfRedactFindEmptyQuery: 'Wpisz tekst, aby wyszukać go w całym dokumencie.',
  pdfRedactFindNoHits: 'Nie znaleziono pasującego tekstu.',
  pdfRedactFindNoTextLayer: 'Ten dokument nie ma warstwy tekstowej. Narysuj ramki bezpośrednio.',
  pdfRedactFindSwitchRect: 'Redaguj ramką',
  pdfRedactFindPageHeader: 'Strona {page}',
  pdfRedactFindSelectAll: 'Zaznacz wszystko',
  pdfRedactFindMarkSelected: 'Oznacz wybrane ({count})',
  pdfRedactFindMarkAll: 'Oznacz wszystko ({count})',
  pdfRedactSaveFirstTitle: 'Zapisać najpierw inne zmiany?',
  pdfRedactSaveFirstBody: 'Zapisz pozostałe zmiany przed zastosowaniem trwałej redakcji.',
  pdfRedactSaveFirstConfirm: 'Zapisz i kontynuuj',
  pdfRedactConfirmTitle: 'Zastosuj trwałą redakcję',
  pdfRedactConfirmSummary: 'Trwale usuniętych zostanie {count} obszarów na {pages} stronach.',
  pdfRedactConfirmIrreversible:
    'Po zastosowaniu tekst, obrazy i adnotacje w zaznaczonych obszarach zostaną trwale usunięte bez możliwości odzyskania.',
  pdfRedactConfirmResidualGeneral:
    'Właściwości dokumentu (tytuł, autor), zakładki i załączniki nie są usuwane przez redakcję obszarów.',
  pdfRedactConfirmResidualFound: 'Uwaga: „{term}” nadal występuje w: {channels}.',
  pdfRedactConfirmAttachments:
    'Dokument zawiera {count} załącznik(ów), które nie zostaną usunięte.',
  pdfRedactConfirmSaveNew:
    'Oryginalny plik pozostaje bez zmian. Zostanie zapisany i otwarty nowy plik ({name}).',
  pdfRedactConfirmSaveInPlace:
    'Zmiany zostaną zastosowane bezpośrednio w tej kopii bez możliwości cofnięcia.',
  pdfRedactConfirmApply: 'Zastosuj redakcję',
  pdfRedactChannelTitle: 'tytuł dokumentu',
  pdfRedactChannelAuthor: 'autor',
  pdfRedactChannelSubject: 'temat',
  pdfRedactChannelKeywords: 'słowa kluczowe',
  pdfRedactChannelCreator: 'aplikacja',
  pdfRedactChannelProducer: 'narzędzie PDF',
  pdfRedactChannelXmp: 'metadane XMP',
  pdfRedactChannelOutline: 'zakładki',
  pdfRedactProgressTitle: 'Stosowanie trwałej redakcji',
  pdfRedactStageChecking: 'Sprawdzanie pliku…',
  pdfRedactStageApplying: 'Trwałe usuwanie treści…',
  pdfRedactStageSaving: 'Zapisywanie pliku…',
  pdfRedactAppliedNew: 'Zastosowano trwałą redakcję i zapisano jako nowy plik.',
  pdfRedactAppliedCopy: 'Zastosowano trwałą redakcję w tej kopii.',
  pdfRedactErrFormField:
    'Nie można redagować pól formularza. Najpierw utwórz kopię przez [⋯] › Zapisz jako › „Spłaszcz do strony”.',
  pdfRedactErrSharedImage:
    'Redakcja obrazu współdzielonego w wielu miejscach została zablokowana ze względów bezpieczeństwa.',
  pdfRedactErrFormXObject: 'Nie można bezpiecznie usunąć zawartości specjalnej grupy obrazów.',
  pdfRedactErrOom:
    'Za mało pamięci urządzenia. Zamknij inne aplikacje lub redaguj mniej obszarów naraz.',
  pdfRedactErrFailed:
    'Nie udało się zastosować trwałej redakcji. Oryginał i oznaczenia pozostały bez zmian.',
  pdfRedactLeaveTitle: 'Odrzucić oznaczenia i wyjść?',
  pdfRedactLeaveBody:
    'Masz {count} niezastosowanych oznaczeń. Wyjście teraz pozostawi oryginalną treść.',
  pdfRedactLeaveContinue: 'Oznaczaj dalej',
  pdfRedactLeaveDiscard: 'Odrzuć i wyjdź',
  pdfRedactErrSameTarget: 'Nie można nadpisać oryginalnego pliku. Wybierz inną nazwę pliku.',
  pdfRedactSaveStructureFirst:
    'Masz niezapisane zmiany w strukturze stron. Najpierw je zapisz, zanim rozpoczniesz trwałe zaczernianie.',
  pdfRedactMarksClearedAfterStructureSave:
    'Struktura stron uległa zmianie, więc poprzednie zaznaczenia zostały wyczyszczone. Zaznacz obszary ponownie.',
  pdfRedactFindSkipped:
    'Wykluczono {count} dopasowań, których nie udało się automatycznie zakryć. Zaczernij je ręcznie prostokątem.',
  pdfRedactPostCheckResidual:
    'Uwaga: tekst zaznaczony do zaczernienia („{terms}”) nadal znajduje się na stronie. Sprawdź i zakryj prostokątem.',
} as const satisfies Record<keyof typeof zh, string>
