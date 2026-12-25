import type { zh } from './zh'

export const pl = {
  appName: 'Wideo',
  untitled: 'Nowe wideo',
  loading: 'Otwieranie edytora wideo…',
  failEditor: 'Nie udało się uruchomić edytora wideo.',
  btnRetry: 'Spróbuj ponownie',
  menuOpenProject: 'Otwórz projekt wideo…',
  menuUpdate: 'Zaktualizuj edytor wideo…',
  menuExport: 'Eksportuj do MP4…',
  exportFailed: 'Eksport nie powiódł się: {error}',
  exporting: 'Eksportowanie… {percent}%',
  exportDone: 'Zapisano jako {name}.',
  exportShow: 'Pokaż w folderze',
  btnCancel: 'Anuluj',
  btnClose: 'Zamknij',
  speechAskTitle: 'Utworzyć napisy z mowy?',
  speechAsk:
    'Trzeba raz pobrać model mowy ({size} MB). Dźwięk jest przetwarzany tylko na tym komputerze i nigdzie nie jest wysyłany.',
  speechGet: 'Pobierz',
  speechGetting: 'Pobieranie modelu mowy… {percent}%',
  speechHearing: 'Spisywanie mowy… {percent}%',
  speechNoModel: 'Aby utworzyć napisy z mowy, trzeba pobrać model mowy.',
  speechGetFailed:
    'Nie udało się pobrać modelu mowy. Sprawdź połączenie z internetem i spróbuj ponownie.',
  speechFailed: 'Nie udało się spisać mowy. Spróbuj ponownie.',
  speechStopped: 'Zatrzymano spisywanie mowy.',
  speechRemove: 'Usuń model mowy…',
  speechRemoveAsk:
    'Usunąć model mowy ({size} MB)? Utworzone już napisy pozostaną. Model zostanie pobrany ponownie przy następnym tworzeniu napisów z mowy.',
  speechRemoveYes: 'Usuń',
  speechNone: 'Nie pobrano modelu mowy.',
  musicDip: 'Ściszaj muzykę podczas mowy',
  musicNone: 'W tym filmie nie ma muzyki dopasowywanej przez aplikację.',
  musicNoSpeech: 'Żaden klip nie zawiera mowy, więc nie ma gdzie ściszyć muzyki.',
  musicDipFailed: 'Nie udało się ściszyć muzyki podczas mowy. {reason}',
  musicStepChanged:
    'Film zmienił się od tego czasu, więc tego kroku nie można cofnąć ani powtórzyć.',
} satisfies Record<keyof typeof zh, string>
