import type { zh } from './zh'

export const pl = {
  homeFolderListLabel: 'Połączone foldery',
  homeFolderEmptyTitle: 'Brak połączonych folderów',
  homeFolderEmptyBody: 'Połącz często używany folder, a jego dokumenty i obrazy pojawią się tutaj.',
  homeFolderLink: 'Dodaj folder',
  homeFolderRelink: 'Połącz ponownie',
  homeFolderRelinkNamed: 'Połącz ponownie {name}',
  homeFolderOk: 'Połączony',
  homeFolderLostRevoked: 'Utracono uprawnienia do tego folderu. Połącz go ponownie.',
  homeFolderLostMissing:
    'Nie znaleziono tego folderu. Jeśli go przeniesiono lub usunięto, połącz go ponownie.',
  homeFolderLost: 'Brak dostępu do folderu. Połącz go ponownie.',
  homeFolderMenu: 'Menu: {name}',
  homeFolderRemove: 'Usuń',
  homeFolderRemoveTitle: 'Usunąć folder „{name}”?',
  homeFolderRemoveBody:
    'Wpisy w ostatnich i ulubionych dla plików z tego folderu (liczba: {count}) również zostaną usunięte. Same pliki zostaną.',
  homeFolderRemoved: 'Folder usunięty.',
  homeFolderBack: 'Folder wyżej',
  homeFolderPath: 'Bieżący folder',
  homeFolderSubfolder: 'Folder',
  homeFolderInsideEmpty: 'W tym folderze nie ma dokumentów ani obrazów do otwarcia.',
  homeDeviceDocsTitle: 'Dokumenty na tym urządzeniu',
  homeDeviceDocsRowMeta: 'Wszystkie dokumenty z telefonu na jednej liście',
  homeDeviceDocsAskBody:
    'Automatycznie znajduje na tym telefonie dokumenty HWP, Word, Excel, PDF i inne i zbiera je tutaj.',
  homeDeviceDocsAskPrivacy:
    'Dokument jest odczytywany tylko wtedy, gdy go otworzysz, i nic nie jest nigdzie wysyłane. Bez tej zgody wszystko działa jak dotąd.',
  homeDeviceDocsAllow: 'Zezwól',
  homeDeviceDocsAllowHint:
    'Na otwartej stronie ustawień włącz dostęp do wszystkich plików dla tej aplikacji, a potem wróć.',
  homeDeviceDocsNotGranted: 'Jeszcze bez zgody. Stuknij ponownie, gdy będzie potrzebna.',
  homeDeviceDocsBack: 'Wróć do folderów',
  homeDeviceDocsLoading: 'Wyszukiwanie dokumentów',
  homeDeviceDocsFailed: 'Nie udało się pobrać listy dokumentów.',
  homeDeviceDocsRetry: 'Szukaj ponownie',
  homeDeviceDocsEmpty: 'Na tym urządzeniu nie znaleziono dokumentów, które można otworzyć.',
  homeDeviceDocsSearch: 'Szukaj po nazwie dokumentu',
  homeDeviceDocsKinds: 'Typ dokumentu',
  homeDeviceDocsKindAll: 'Wszystkie',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Inne',
  homeDeviceDocsCount: 'Dokumenty: {count}',
  homeDeviceDocsNoMatch: 'Brak pasujących dokumentów.',
  homeDeviceDocsMore: 'Pokaż jeszcze {count}',
  homeDeviceDocsOpenFailed:
    'Nie udało się otworzyć dokumentu. Mógł zostać usunięty albo dostęp do wszystkich plików jest wyłączony.',
} as const satisfies Record<keyof typeof zh, string>
