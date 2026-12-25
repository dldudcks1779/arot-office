import type { zh } from './zh'

export const pl = {
  recordingName: 'Nagranie {when}',
  noteFiles: 'Notatki głosowe',
  dlgSaveTitle: 'Zapisz notatkę głosową',
  dlgPickModel: 'Wybierz plik modelu mowy',
  modelFiles: 'Modele mowy',
  dlgOpenSound: 'Otwórz plik audio',
  soundFiles: 'Pliki audio',
  allFiles: 'Wszystkie pliki',

  dlgMakeTitle: 'Utwórz dokument',
  filesHwp: 'Dokumenty HWP',
  filesWord: 'Dokumenty Word',
  filesExcel: 'Skoroszyty Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Tekst',
  filesSubtitles: 'Napisy',
  replaceMsg: '„{name}” już istnieje. Zastąpić?',
  replaceDetail: 'Obecna zawartość tego pliku zostanie utracona.',
  openNow: 'Ten plik jest teraz otwarty. Wybierz inną nazwę.',
  failMake:
    'Nie udało się utworzyć. Notatka pozostała bez zmian. Spróbuj z inną nazwą lub w innym miejscu.',

  btnSave: 'Zapisz',
  btnDontSave: 'Nie zapisuj',
  btnCancel: 'Anuluj',
  btnLater: 'Później',
  btnDiscard: 'Odrzuć',
  btnDelete: 'Usuń',
  btnReplace: 'Zastąp',
  btnKeepRecording: 'Kontynuuj nagrywanie',
  btnFinishAndClose: 'Zakończ nagrywanie i zamknij',
  btnSaveAs: 'Zapisz pod inną nazwą',
  btnTryAgain: 'Spróbuj ponownie',
  btnOk: 'OK',

  closeUnsavedMsg: 'Zapisać zmiany w „{name}”?',
  closeUnsavedDetail:
    'Jeśli nie zapiszesz, poprawki zostaną utracone. Tekst transkrypcji pozostanie.',

  recordingMsg: 'Trwa nagrywanie.',
  recordingTabDetail:
    'Jeśli będziesz kontynuować nagrywanie, zamknie się tylko karta. Przywróci ją przycisk „Trwa nagrywanie”.',
  recordingHideDetail:
    'Jeśli będziesz kontynuować nagrywanie, ukryje się tylko okno. Przywróci je ikona obok zegara.',
  recordingMinimizeDetail: 'Jeśli będziesz kontynuować nagrywanie, okno zostanie zminimalizowane.',

  noAnswerMsg:
    'Program nagrywający nie odpowiada, więc nagrywanie jeszcze się nie zakończyło. Dotychczasowy dźwięk jest na tym komputerze. Spróbuj ponownie za chwilę.',
  endedUnsettledMsg:
    'Nagrywanie się zakończyło. Dźwięk jest na liście niezapisanych nagrań na tym komputerze.',

  settleMsg: 'Zapisać nagranie?',
  settleDetail:
    'Po wybraniu „Później” pozostanie na liście niezapisanych nagrań na tym komputerze.',
  discardMsg: 'Odrzucić to nagranie?',
  discardDetail: 'Dźwięk zostanie usunięty. Tego nie można cofnąć.',
  discardAddedDetail:
    'Usunięte zostanie tylko to, co właśnie nagrano. Pierwotna notatka pozostanie. Tego nie można cofnąć.',

  deleteMsg: 'Usunąć to nagranie?',
  deleteWithAddedDetail:
    'Usunięte zostanie też wszystko, co nagrano jako ciąg dalszy. Tego nie można cofnąć.',
  deleteChangesMsg: 'Poprawki też zostaną utracone.',
  deleteChangesDetail:
    'Nie można odczytać notatki, do której dodano to nagranie, więc niezapisanych poprawek nie udało się do niej przenieść. Usunąć mimo to?',
  deleteRefusedMsg: 'Jest otwarte w karcie albo nadal sprawdzane, więc nie zostało usunięte.',

  changedMsg: 'Ta notatka została zmieniona gdzie indziej.',
  changedDetail:
    'Aby zachować obie wersje, to, co tu widzisz, zostanie zapisane pod inną nazwą. Plik pozostanie bez zmian.',
  goneMsg: 'Plik tej notatki zniknął.',
  goneDetail: 'Mógł zostać przeniesiony lub usunięty. Zapisz to, co tu widzisz, pod inną nazwą.',
  notReplacedMsg:
    'W tym miejscu nie można bezpiecznie zastąpić pliku. Pierwotny plik pozostał bez zmian. Zapisz pod inną nazwą lub w innym miejscu.',
  inUseMsg: 'Inny program używa tego pliku, więc nie został on zapisany.',
  inUseDetail:
    'Zamknij plik w tamtym programie albo chwilę poczekaj i spróbuj ponownie. Pierwotny plik pozostał bez zmian.',
  openElsewhere: 'Ten plik jest otwarty w innej karcie. Wybierz inną nazwę.',

  updateHeldMsg: 'GenOffice zainstaluje aktualizację, gdy zakończysz nagrywanie.',

  failNotANote: 'Ten plik nie jest notatką głosową.',
  failTooLarge: 'Ta notatka głosowa jest za duża, aby ją otworzyć.',
  failUnreadable: 'Nie można odczytać pliku.',
  failGone: 'Tego nagrania już nie ma.',
  failNoRecorder:
    'Brakuje części programu GenOffice potrzebnej notatkom głosowym. Zainstaluj GenOffice ponownie.',
  failSave: 'Nie udało się zapisać notatki. Nagranie nadal jest na tym komputerze.',
  failNoSpace: 'Dysk jest pełny. Nagranie nadal jest na tym komputerze.',
  failDeleteSound: 'Nie udało się usunąć dźwięku.',

  trayRecording: 'Trwa nagrywanie',
  trayPaused: 'Nagrywanie wstrzymane',
  trayOpen: 'Pokaż nagranie',
} satisfies Record<keyof typeof zh, string>
