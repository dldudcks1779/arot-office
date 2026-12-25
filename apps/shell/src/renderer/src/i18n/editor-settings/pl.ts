import type { zh } from './zh'

export const pl = {
  sectionDesc:
    'Wyłączone edytory znikają z list nowych dokumentów, a przy otwieraniu ich pliku aplikacja zapyta, czy je włączyć. Otwarte dokumenty pozostają otwarte.',
  aiOffKeeps:
    'Wyłączenie AI nie usuwa logowań, kluczy, umiejętności ani ustawień; po ponownym włączeniu wszystko wraca. Polecenia terminala i MCP działają dalej.',
  aiOffAsk: 'Uruchomione zadania AI: {count}. Zatrzymać je i wyłączyć AI?',
  aiOffStop: 'Zatrzymaj i wyłącz',
  aiOffCancel: 'Anuluj',
  saveFailed: 'Nie udało się zmienić. Spróbuj ponownie.',
  videoName: 'Edytor wideo',
  videoNone:
    'Przycinaj filmy, dodawaj napisy i zapisuj je jako MP4. Dodaj tylko, jeśli potrzebujesz (pobieranie ok. {size} MB).',
  videoOutdated: 'Ta wersja wymaga nowego pobrania (ok. {size} MB). Twoje filmy zostaną zachowane.',
  videoAdd: 'Dodaj',
  videoAddFile: 'Dodaj z pliku…',
  videoUpdate: 'Aktualizuj',
  videoGetting: 'Pobieranie {percent}%',
  videoUnpacking: 'Instalowanie {percent}%',
  videoReady: 'Dodano. Nowy film utworzysz przyciskiem + na pasku kart (zajmuje {size} MB).',
  videoRemove: 'Usuń',
  videoRemoving: 'Usuwanie…',
  videoRemoveAsk: 'Usunąć edytor wideo? Twoje filmy zostaną zachowane.',
  videoFailedDownload:
    'Pobieranie nie powiodło się. Sprawdź połączenie z internetem i spróbuj ponownie.',
  videoFailedFile: 'Ten plik nie jest przeznaczony dla tej wersji.',
  videoFailedDisk: 'Nie udało się zapisać. Sprawdź wolne miejsce na dysku.',
  videoFailedOpen: 'Najpierw zamknij wszystkie otwarte karty wideo, a potem usuń.',
  videoFailedRemove:
    'Nie udało się usunąć części plików. Uruchom aplikację ponownie i spróbuj jeszcze raz.',
} satisfies Record<keyof typeof zh, string>
