import type { zh } from './zh'

export const pl = {
  homeRunSaveAsReceived: 'To otrzymany plik. Zapisanie spowoduje utworzenie nowego pliku.',
  homeRunEditorOffTitle: 'Edytor {name} jest wyłączony',
  homeRunEditorOffBody: 'Włącz go, aby otworzyć ten plik. Możesz go znowu wyłączyć w ustawieniach.',
  homeRunEditorOffConfirm: 'Włącz i otwórz',
  homeRunReceiveTitle: 'Odebrane pliki',
  homeRunReceiveCount: 'Pliki: {count}',
  homeRunReceiveClose: 'Zamknij odebrane pliki',
  homeRunReceiveOpen: 'Otwórz',
  homeRunReceivePdfOff: 'Narzędzia PDF są wyłączone',
  homeRunReceivePdfOn: 'Włącz i kontynuuj',
  homeRunNext: 'Dalej',
  homeRunSkip: 'Pomiń',
  homeHelpAccessTitle: 'Uprawnienia i dostęp',
  homeAccessFiles: 'Pliki',
  homeAccessFilesBody:
    'Aplikacja otwiera tylko pliki, które wybierzesz, jej udostępnisz lub otworzysz z połączonego folderu.',
  homeAccessFolders: 'Foldery',
  homeAccessFoldersBody: 'Karta Foldery pokazuje tylko foldery, które połączysz.',
  homeAccessCamera: 'Aparat',
  homeAccessCameraAndroid:
    'Podczas skanowania opcją [Dokument] skaner Google korzysta z aparatu na własnym ekranie. Przy pierwszym użyciu opcji [Książka] GenOffice poprosi o uprawnienie do aparatu. Zrobione zdjęcia nie opuszczają urządzenia.',
  homeAccessCameraIos:
    'Aparat jest używany podczas skanowania dokumentów. Przy pierwszym skanowaniu iOS może poprosić o dostęp do aparatu. Zrobione zdjęcia nie opuszczają urządzenia.',
  homeAccessCameraBody: 'Aparat jest używany podczas skanowania dokumentów.',
  homeAccessInternetBody:
    'Aplikacja łączy się z internetem, gdy korzystasz z AI lub otwierasz plik HTML z treścią online. Pyta też sklep z aplikacjami o nową wersję; możesz to wyłączyć w ustawieniach.',
  homeAccessInternetAndroid:
    'W Androidzie Google może pobrać składniki do skanowania i rozpoznawania tekstu oraz otrzymuje dane o użytkowaniu i dane diagnostyczne. Zeskanowana treść pozostaje na urządzeniu.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Przewodnik powitalny',
  homeRunStart: 'Zaczynamy',
  homeRunTipEditButton: 'Aby wprowadzić zmiany, stuknij [Edytuj]',
  homeRunTipFlowView: 'Aby dopasować tekst do ekranu, stuknij [{view}]',
  homeRunTipFirstEdit:
    'Kopia odzyskiwania tworzy się automatycznie. Oryginał zapisuje się po stuknięciu [Gotowe]',
  homeRunTipFirstKeyboard: 'Zmieniaj formatowanie tekstu przyciskiem [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Otwieraj i edytuj dokumenty HWP, Word, Excel, PowerPoint, PDF, Markdown i inne w jednej aplikacji.',
  homeRunDocsTitle: 'Jakie dokumenty otwiera',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Czytaj i edytuj je od razu na telefonie.',
  homeRunDocsPdfTitle: 'PDF: podgląd, edycja, skanowanie',
  homeRunDocsPdfBody: 'Dodawaj notatki i podpisy albo skanuj papier do PDF.',
  homeRunDocsMoreTitle: 'Markdown, mapy myśli i więcej',
  homeRunDocsMoreBody: 'Otwiera też tekst, HTML i e-booki (EPUB).',
  homeRunEditTitle: 'Edytuj i zapisuj',
  homeRunEditTextTitle: 'Tekst i formatowanie',
  homeRunEditTextBody:
    'Stuknij [Edytuj], aby wprowadzać zmiany, a [Aa], aby zmienić formatowanie tekstu.',
  homeRunEditTableTitle: 'Tabele',
  homeRunEditTableBody: 'Wstawiaj i usuwaj wiersze oraz kolumny, scalaj i dziel komórki.',
  homeRunEditSaveTitle: 'Zapisywanie',
  homeRunEditSaveBody:
    'Stuknij [Gotowe], aby zapisać w oryginalnym pliku. Podczas edycji zachowywana jest kopia do odzyskania.',
  homeRunFreeTitle: 'Za darmo',
  homeRunFreeAccount: 'Bez konta',
  homeRunFreeAds: 'Bez reklam',
  homeRunFreePayment: 'Bez płatności',
  homeRunFreeBody:
    'W aplikacji nie ma nic do kupienia. AI jest na początku wyłączona; jeśli ją włączysz, działa na Twojej subskrypcji lub kluczu.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Wszystkie dokumenty na urządzeniu',
  homeAccessDeviceBody:
    'Jeśli na to pozwolisz, aplikacja sama znajdzie dokumenty na telefonie i pokaże je na karcie Foldery w sekcji „{section}”. Pliki są odczytywane dopiero po otwarciu, a lista zostaje na telefonie.',
  homeAccessDeviceNote:
    '[Zezwól] otwiera stronę ustawień Androida. Z aplikacji można korzystać i bez tego.',
  homeAccessDeviceAllow: 'Zezwól',
  homeAccessDeviceGranted: 'Zezwolono',
  homeAccessFilesBodyDevice:
    'Aplikacja otwiera pliki, które wybierzesz, udostępnisz jej lub masz w połączonym folderze. Z dostępem do wszystkich dokumentów znajduje też dokumenty na telefonie.',
  homeAccessFoldersBodyDevice:
    'Karta Foldery pokazuje połączone foldery, a jeśli na to pozwolisz, także „{section}”.',
  homeRunPermTitle: 'Pozwól aplikacji znaleźć dokumenty',
  homeRunPermSub: 'Z aplikacji można korzystać i bez tego.',
  homeRunPermOptional: 'Opcjonalnie',
  homeRunPermDeviceBody:
    'Zbiera pliki HWP, Word, Excel i PDF z telefonu w „{section}” na karcie Foldery. Nic nie opuszcza telefonu.',
  homeRunPermFolderBody: 'Miej często używany folder na karcie Foldery.',
  homeRunPermMore:
    'Kiedy używany jest aparat i internet, sprawdzisz w {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
