import type { zh } from './zh'

export const pl = {
  aiAssistant: 'Asystent AI',
  cardChecking: 'Sprawdzanie…',
  cardNotInstalled: 'Nie zainstalowano',
  cardSignedOut: 'Nie zalogowano',
  cardSigningIn: 'Logowanie…',
  cardReady: 'Połączono',
  cardReadyPlan: 'Połączono · {plan}',
  cardMetered: 'Zalogowano, ale nie w ramach subskrypcji',
  cardMeteredAccepted: 'W użyciu · opłata za zużycie',
  cardError: 'Nie udało się sprawdzić połączenia',
  cardErrNeedsUpdate:
    'Program {provider} na tym komputerze jest zbyt stary. Zaktualizuj go, a potem sprawdź ponownie.',
  cardErrNeedsUpdateVersion:
    'Program {provider} na tym komputerze ({version}) jest zbyt stary; potrzebna jest wersja {minimum} lub nowsza. Uruchom {command} w terminalu, a potem sprawdź ponownie.',
  cardErrNeedsUpdatePath: 'Plik uruchamiany przez tę aplikację:',
  cardErrNeedsUpdateWindows:
    'Aktualizacja {provider} w WSL (Ubuntu) lub w innym folderze nie zmienia tego pliku. Uruchom {command} w Windows PowerShell.',
  claudeDesktopNote:
    'Aplikacja desktopowa Claude to nie Claude Code, który uruchamia ta aplikacja. Claude Code to osobny program używany w terminalu, więc instalacja lub aktualizacja aplikacji desktopowej go nie zmienia.',
  cardErrTimeout: 'Program {provider} nie odpowiedział na czas. Sprawdź ponownie za chwilę.',
  cardErrFailed: 'Podczas sprawdzania {provider} wystąpił problem. Sprawdź ponownie.',
  actionInstall: 'Zainstaluj',
  actionLogin: 'Zaloguj się',
  actionLoginWindow: 'Przeglądarka się nie otworzyła?',
  actionLoginWithCode: 'Przeglądarka pokazuje kod?',
  actionLoginBrowser: 'Zaloguj się w przeglądarce',
  actionRecheck: 'Sprawdź ponownie',
  actionAcceptMetered: 'Użyj mimo to',
  actionInstallHelp: 'Oficjalna instrukcja instalacji',
  actionOpenSettings: 'Otwórz ustawienia',
  actionDismiss: 'Zamknij',
  actionSwitchAccount: 'Zaloguj się na inne konto',
  actionLogout: 'Wyloguj się',
  installNote:
    'Oficjalne polecenie instalacji firmy {vendor} zostanie uruchomione w nowym oknie terminala.',
  loginNote: 'Strona logowania, która się otworzy, należy do firmy {vendor}.',
  signingInBrowserNote:
    'Zaloguj się na swoje konto {vendor} w otwartej przeglądarce i zezwól na dostęp. Połączenie nastąpi samo, gdy skończysz.',
  signingInWindowNote:
    'Postępuj zgodnie ze wskazówkami u góry okna logowania, które właśnie się otworzyło. Zaloguj się na nowo otwartej stronie logowania {vendor} w przeglądarce: okno zamknie się samo i połączenie zostanie nawiązane. Strona logowania otwarta wcześniej już nie działa; zamknij ją.',
  meteredWarning: 'To nie jest subskrypcja: płacisz za faktyczne zużycie.',
  meteredMeaning:
    'To logowanie korzysta z klucza API lub konta rozliczanego za zużycie albo nie udało się ustalić jego rodzaju. Po wybraniu „Użyj mimo to” AI będzie działać przez to połączenie, a każde żądanie obciąży to konto.',
  connectTitle: 'Połącz AI, aby zacząć',
  connectBody:
    'AI działa na Twojej istniejącej subskrypcji Claude, ChatGPT lub Google Antigravity. Klucz API nie jest potrzebny.',
  connectProviderTitle: 'Połączenie {provider} jest teraz niedostępne',
  connectRequestHeld:
    'Prośba zostanie wysłana, gdy połączenie zacznie działać. Jeśli zmienisz tekst, nie zostanie wysłana automatycznie.',
  connectKeyBody:
    'Konfiguracja dostawcy {provider} nie została ukończona. Dokończ ją w Ustawieniach lub wybierz inne AI.',
  errNotConnected:
    'Żadne AI nie jest połączone. Najpierw połącz subskrypcję Claude, ChatGPT, Codex lub Antigravity albo bezpłatne AI.',
  errNotInstalled: 'Na tym komputerze nie znaleziono programu {provider}.',
  errSignedOut: 'Logowanie do {provider} wygasło. Zaloguj się ponownie, aby kontynuować.',
  errRateLimit: 'Limit subskrypcji {provider} został wyczerpany.',
  errRateLimitReset: 'Limit subskrypcji {provider} został wyczerpany. Odnowi się o {time}.',
  errChatGptAppLimit:
    'Ta aplikacja wykorzystała dostępne dla niej użycie ChatGPT. Może to być limit całego planu albo limit ustawiony dla tej aplikacji. Sprawdź w ChatGPT w Ustawienia → Użycie.',
  errUnsafeTools:
    'Program {provider} uruchomił się z włączonymi własnymi narzędziami, więc ze względów bezpieczeństwa zatrzymano działanie.',
  errMeteredNotAccepted:
    'Połączenie {provider} jest rozliczane za zużycie i nie zostało jeszcze dopuszczone. Aby z niego korzystać, wybierz „Użyj mimo to” w ustawieniach połączenia.',
  errNeedsUpdate:
    'Program {provider} jest zbyt stary dla tej funkcji. Zaktualizuj go i spróbuj ponownie.',
  errHeadlessLimit: 'Osiągnięto godzinny limit żądań automatycznych.',
  errHeadlessLimitReset:
    'Osiągnięto godzinny limit żądań automatycznych. Będą znów możliwe o {time}.',
  connectFreeHint: 'Nie masz subskrypcji? W Ustawieniach połączysz darmowe AI w około minutę.',
  actionConnectFree: 'Połącz za pomocą klucza API',
  errFreeLimit:
    'Dzisiejszy darmowy limit został wykorzystany. Spróbuj ponownie jutro lub wybierz inne AI w Ustawieniach.',
  errFreeLimitReset:
    'Dzisiejszy darmowy limit został wykorzystany. Możesz znów korzystać o {time}.',
  errFreeTierModel:
    'Ten model nie ma darmowego poziomu, więc darmowy klucz nie może go używać. Wybierz model objęty darmowym poziomem (np. model Flash) albo włącz rozliczenia w konsoli dostawcy.',
  continueWith: 'Kontynuuj z {provider}',
  continueMeteredNote:
    'Połączenie {provider} nie jest subskrypcją: dalsza praca jest płatna za zużycie.',
  usageLine: 'Wykorzystano {percent}% · odnowienie o {time}',
  usageWindowFiveHour: 'Limit 5-godzinny',
  usageWindowSevenDay: 'Limit 7-dniowy',
  noticeTitle: 'Zanim użyjesz AI w ramach subskrypcji',
  noticeSend:
    'Treść dokumentu i rozmowa są wysyłane do Anthropic, OpenAI lub Google z Twojego własnego konta. Każde żądanie zawiera też nazwę, tytuł i opis każdej umiejętności ustawionej na „Decyduje AI”; wysyłane są też używane umiejętności i pliki umiejętności odczytane przez AI.',
  noticeTraining:
    'To, czy te treści służą do trenowania AI, zależy od ustawień Twojego konta w danej firmie.',
  noticeCodexHistory:
    'Ta aplikacja wyłącza zapisywanie historii rozmów w Codex, ale Codex może nadal przechowywać własne dzienniki diagnostyczne na tym komputerze.',
  noticePdfWholeDocument:
    'W edytorze PDF odczytywanie stron przez AI i tłumaczenie dokumentu mogą wysyłać obrazy stron i cały tekst dokumentu.',
  noticeAck: 'Rozumiem',
  codexNotice:
    'Korzystanie z subskrypcji Codex wewnątrz aplikacji nie jest metodą oficjalnie zalecaną przez OpenAI.',
  truncatedNotice:
    'Dane wejściowe były zbyt długie, więc ich część została obcięta przed wysłaniem.',
  pickerAuto: 'Automatycznie',
  pickerAutoUsing: 'Automatycznie · {provider}',
  pickerAutoUsingModel: 'Automatycznie · {provider} · {model}',
  pickerDefaultModel: 'Model domyślny',
  pickerDefaultModelNamed: 'Model domyślny · {model}',
  pickerSubscription: 'Subskrypcja',
  pickerPaid: 'Płatne',
  pickerPaidTitle: 'Opłata za zużycie, nieobjęte subskrypcją',
  pickerNotConnected: 'Połącz AI',
  guideQuestion: 'Z jakiego AI już korzystasz?',
  guidePathClaudeTitle: 'Mam płatną subskrypcję Claude',
  guidePathClaudeBody:
    'Potrzebny jest plan Pro lub Max. Darmowe konto Claude nie może się połączyć.',
  guidePathCodexTitle: 'Korzystam z ChatGPT',
  guidePathCodexBody:
    'Zaloguj się do programu Codex firmy OpenAI kontem ChatGPT. Darmowy plan pozwala tylko na niewielkie użycie.',
  guidePathFreeTitle: 'Jeszcze z żadnego',
  guidePathFreeBody:
    'Połącz darmowe AI w około minutę. Dopóki korzystasz z niego za darmo, wysyłane treści mogą posłużyć do ulepszania AI tej firmy.',
  guideBack: 'Wybierz inny sposób',
  guideBadgeReady: 'Połączono',
  guideBadgeInstalled: 'Zainstalowano',
  guideBadgeCheck: 'Do sprawdzenia',
  guideStepsLabel: 'Kroki połączenia',
  stepInstall: 'Instalacja programu',
  stepLogin: 'Logowanie',
  stepReady: 'Połączono',
  installReturnNote:
    'Podczas pobierania to okno może przez kilka minut nic nie pokazywać. Nie zamykaj go. Gdy instalacja się zakończy, wróć tutaj. Aplikacja sama sprawdzi ponownie.',
  loginHowNote:
    'Po kliknięciu otworzy się przeglądarka. Zaloguj się na konto {vendor} i kliknij Zezwól, a połączenie nastąpi samo.',
  signingInStalledNote:
    'Jeśli strona logowania nie otworzyła się w przeglądarce, otwórz okno logowania przyciskiem poniżej. Jeśli wciąż logujesz się w przeglądarce, nie naciskaj go, tylko dokończ logowanie tam: przycisk przerywa to logowanie i zaczyna od nowa.',
  actionLoginWindowOpen: 'Otwórz okno logowania',
  loginUnfinishedNote:
    'Logowanie nie zostało ukończone. Jeśli przeglądarka pokazuje kod, trzeba go wkleić w oknie logowania: otwórz okno i zaloguj się tam ponownie. Wcześniej pokazany kod nie jest już ważny.',
  loginWindowTitle: 'Logowanie do {provider}',
  loginWindowIntro:
    'To jest okno logowania programu {provider}. Tekst po angielsku poniżej wyświetla program {provider}.',
  loginWindowStepBrowser:
    'Gdy w przeglądarce otworzy się strona logowania {vendor}, zaloguj się i zezwól na dostęp. To okno zamknie się wtedy samo.',
  loginWindowStepAddress:
    'Jeśli przeglądarka się nie otworzyła, zaznacz myszą adres poniżej zaczynający się od https://, a potem kliknij prawym przyciskiem myszy, aby go skopiować. Wklej go w pasek adresu przeglądarki, aby otworzyć stronę logowania.',
  loginWindowStepCode:
    'Jeśli po zalogowaniu przeglądarka pokaże kod, skopiuj cały kod (jeśli jest przycisk kopiowania, użyj go). Kliknij raz prawym przyciskiem myszy w tym oknie, aby go wkleić, a potem naciśnij Enter. To normalne, że wklejony kod nie jest widoczny.',
  loginWindowStepInvalid:
    'Jeśli zobaczysz "Invalid code", kod nie został skopiowany w całości. Nie zamykaj tego okna, skopiuj kod ponownie i wklej go.',
  loginWindowClosing:
    'Logowanie nie zostało ukończone. Gdy przeczytasz powyższe komunikaty, naciśnij Enter, aby zamknąć to okno. Aby spróbować ponownie, jeszcze raz naciśnij przycisk logowania.',
  actionCancelLogin: 'Anuluj logowanie',
  actionUpdate: 'Zaktualizuj',
  updateNote:
    'Po kliknięciu oficjalna aktualizacja firmy {vendor} uruchomi się w nowym oknie. Gdy się tam zakończy, wróć tutaj.',
  guideInfoHint:
    'Nadal nie działa? Skopiuj informacje o połączeniu i wyślij je osobie, która Ci pomaga. Nie zawierają konta ani ścieżek plików.',
  actionCopyInfo: 'Kopiuj informacje dla pomocy',
  copyInfoDone: 'Skopiowano',
  actionConnectHelp: 'Zobacz każdy krok na ekranie (strona po koreańsku)',
  guidePathChatGptBody:
    'Zaloguj się kontem ChatGPT i korzystaj ze swojego planu. Nie trzeba nic instalować. Darmowy plan pozwala tylko na niewielkie użycie.',
  guideUseCodex: 'Używasz już programu Codex na tym komputerze? Połącz przez Codex',
  guideUseDirect: 'Połącz bezpośrednio w aplikacji, bez programu Codex',
  chatgptLoginNote:
    'W przeglądarce otworzy się strona logowania ChatGPT. Zaloguj się i zezwól tej aplikacji na korzystanie z Twojego planu ChatGPT; połączenie nastąpi samo.',
  chatgptLoginUnfinishedNote:
    'Logowanie nie zostało ukończone. Naciśnij ponownie, aby zacząć od nowa. Do połączenia potrzebna jest Twoja zgoda na korzystanie z planu ChatGPT.',
  chatgptLoginNoPlanNote:
    'Logowanie do ChatGPT się udało, ale ta aplikacja nie dostała zgody na korzystanie z Twojego planu. Naciśnij ponownie i na stronie zgody zezwól na korzystanie z planu. Jeśli już to zrobiłeś, OpenAI może nie udostępniać tego dla Twojego konta (np. zarządzanego przez firmę lub szkołę) albo planu. Wtedy możesz połączyć się przez program Codex.',
  chatgptLoginDeniedNote:
    'Zalogowano się w przeglądarce, ale OpenAI nie przyjęło tego połączenia albo nie udało się sprawdzić jego odpowiedzi. Sprawdź, czy data i godzina na tym komputerze są prawidłowe, a potem naciśnij ponownie, aby zacząć od nowa.',
  chatgptLoginNetworkNote:
    'Nie udało się dokończyć logowania: nie można połączyć się z OpenAI albo nie otworzyła się przeglądarka. Sprawdź połączenie z internetem (także sieć firmową, VPN lub proxy), a potem naciśnij ponownie.',
  chatgptLoginWorkspacePolicyNote:
    'To konto ChatGPT należy do obszaru roboczego zarządzanego przez firmę lub szkołę, a OpenAI nie pozwala aplikacjom korzystać z planu ChatGPT obszaru roboczego. Administrator obszaru roboczego nie ma ustawienia, które pozwoliłoby na tę aplikację, więc ponowne logowanie nic nie da. Zaloguj się na osobiste konto ChatGPT (Go, Plus lub Pro) albo połącz się przez kartę Codex.',
  chatgptLoginNotAllowedNote:
    'Ta aplikacja nie dostała zgody na korzystanie z Twojego planu ChatGPT albo przeglądarka wróciła z logowania z błędem. Naciśnij ponownie, zaloguj się i wyraź zgodę na stronie zgody.',
  chatgptSigningInNote:
    'Zaloguj się kontem ChatGPT w otwartej przeglądarce i zezwól tej aplikacji na korzystanie z Twojego planu. Połączenie nastąpi samo.',
  chatgptPlanNote:
    'AI w tej aplikacji działa w ramach Twojego planu ChatGPT. Rozłączenie dotyczy tylko tej aplikacji; inne programy na tym komputerze pozostają zalogowane.',
  actionContinueWithChatGpt: 'Kontynuuj z ChatGPT',
  actionManageUsage: 'Zarządzaj użyciem',
  browserPageDoneTitle: 'Dokańczanie w aplikacji',
  browserPageDoneBody:
    'Zamknij tę kartę i wróć do aplikacji. Aplikacja dokończy połączenie i pokaże wynik.',
  browserPageFailedTitle: 'Nie udało się połączyć',
  browserPageFailedBody: 'Wróć do aplikacji i spróbuj ponownie.',
  cardOff: 'Wyłączone w tej aplikacji',
  offNote:
    'Ta aplikacja nie uruchamia programu {provider} ani nie sprawdza jego stanu. Logowanie {provider} na tym komputerze i korzystanie z niego w terminalu pozostają bez zmian.',
  offElsewhereNote: 'Możesz ponownie z niego korzystać w Ustawienia → AI.',
  offSwitchNote:
    '„Nie używaj w tej aplikacji” zostawia logowanie {provider} na tym komputerze i zatrzymuje tylko tę aplikację. Wylogowanie dotyczy całego komputera.',
  actionTurnOff: 'Nie używaj w tej aplikacji',
  actionTurnOn: 'Używaj ponownie',
  connectOffTitle: '{provider} jest wyłączony w tej aplikacji',
  connectOffBody:
    'Kliknij „Używaj ponownie” na karcie {provider} w Ustawienia → AI albo wybierz inną AI.',
  errOffInApp:
    '{provider} jest wyłączony w tej aplikacji, więc nic nie zostało uruchomione. Możesz ponownie z niego korzystać w Ustawienia → AI.',
  guideBadgeOff: 'Wyłączone',
  guidePathAntigravityTitle: 'Korzystam z Google Antigravity',
  guidePathAntigravityBody:
    'Zaloguj się kontem Google w programie Antigravity firmy Google, aby korzystać ze swojego planu Google AI.',
  antigravityCardNote:
    'Działa w panelu AI oraz w trybie Agenta przez oficjalny protokół ACP narzędzia Antigravity CLI. Zgodnie z warunkami Google pracownicy i podwykonawcy Google mogą przeglądać wymieniane treści, które mogą też służyć do ulepszania produktów Google, dlatego nie wysyłaj poufnych materiałów. O wykorzystaniu do ulepszania decydujesz w ustawieniach Antigravity. Tylko dla osób od 18 lat. Uruchomienia z tej aplikacji nie zużywają kredytów AI po przekroczeniu limitu planu.',
  copilotCardNote:
    'To połączenie jest w fazie próbnej. Tryb „Automatycznie” go nie wybiera, więc aby z niego korzystać, wybierz je samodzielnie. Działa tylko w panelu AI. Każde żądanie zużywa środki AI z Twojego planu Copilot, a w planie bezpłatnym limit może się szybko wyczerpać. W planach indywidualnych przesyłane treści mogą służyć do trenowania modeli, chyba że wyłączysz to w ustawieniach GitHub, dlatego nie wysyłaj materiałów poufnych. Jeśli jesteś zalogowany w GitHub CLI, używane jest to logowanie. Dokumenty z Dysku Google nie są wysyłane przez to połączenie.',
  errChatOnly:
    'Połączenie {provider} działa tylko w czacie AI. Do tego zadania wybierz inną AI w Ustawienia → AI.',
  freeSolarDesc:
    'Do 100 darmowych rozmów dziennie, bez logowania i bez klucza API. Długie zadanie może liczyć się jako kilka rozmów. Jest używany tylko wtedy, gdy jest włączony, i żadna inna AI nie przełącza się na niego sama.',
  freeSolarTurnOn: 'Włącz',
  freeSolarTurnOff: 'Wyłącz',
  freeSolarOn: 'Włączony',
  freeSolarOff: 'Wyłączony',
  freeSolarStarting: 'Uruchamianie…',
  freeSolarQuota:
    'Pozostałe darmowe rozmowy dziś: {remaining}/{limit} (reset o północy czasu koreańskiego)',
  freeSolarPrivacy:
    'Gdy jest włączony, rozmowa i token darmowego użycia tej instalacji są wysyłane do usługi Solar Free. Usługa ustala kraj i sieć na podstawie adresu połączenia. Bez opcjonalnej zgody rozmowy nie są zapisywane.',
  errSolarDaily: 'Darmowe rozmowy na dziś się skończyły. Reset o północy czasu koreańskiego.',
  errSolarDailyReset: 'Darmowe rozmowy na dziś się skończyły. Znów możesz korzystać od {time}.',
  errSolarNetworkDaily:
    'Darmowy limit tej sieci na dziś się wyczerpał. Użyj innej sieci lub spróbuj ponownie po północy czasu koreańskiego.',
  errSolarMonth:
    'Limit Solar Free na ten miesiąc się wyczerpał. Znów możesz korzystać w przyszłym miesiącu.',
  errSolarShared:
    'Darmowe użycie w tej sieci jest ograniczone, bo dziś korzystano z kilku sieci. W sieciach używanych już dzisiaj nadal działa.',
  errSolarTooNew: 'Darmowe użycie jest chwilowo ograniczone. Spróbuj ponownie za kilka godzin.',
  errSolarRevoked:
    'Uprawnienie do darmowego użycia zostało cofnięte. Włącz ponownie Solar Free w Ustawienia → AI.',
  errSolarRegion:
    'Obecnie nie można rozpocząć korzystania z Solar Free spoza Korei. Spróbuj później.',
  errSolarNetwork: 'W tej sieci (chmura lub hosting) nie można korzystać z Solar Free.',
  errSolarInstallLimit:
    'Zbyt wiele instalacji w tej sieci rozpoczęło darmowe użycie. Spróbuj jutro.',
  errSolarPaused:
    'Solar Free jest wstrzymany. Zostanie sprawdzony ponownie przy następnym uruchomieniu aplikacji.',
  errSolarInstallsPaused: 'Obecnie nie można uruchomić Solar Free. Spróbuj później.',
  errSolarTooLarge: 'Treść jest za długa. Skróć rozmowę i spróbuj ponownie.',
  errSolarRejected:
    'Nie udało się przetworzyć żądania. Skróć treść lub usuń obrazy i spróbuj ponownie.',
  errSolarFailed: 'Nie udało się przetworzyć żądania.',
  errSolarUnavailable: 'Wystąpił chwilowy błąd. Spróbuj za moment.',
  errSolarUnreachable: 'Nie udało się połączyć z Solar Free. Sprawdź połączenie z internetem.',
  errSolarOffTopic:
    'Solar Free służy tylko do pracy z dokumentami w tej aplikacji. Jeśli prośba dotyczyła dokumentu, dopisz „w tym dokumencie” i wyślij ją ponownie.',
  connectFreeSolarTitle: 'Solar Free jest wyłączony',
  connectFreeSolarBody:
    'Włącz Solar Free w Ustawienia → AI, aby od razu z niego korzystać bez logowania. Możesz też wybrać inną AI.',
  freeSolarQuotaLine: 'Dziś zostało {remaining} z {limit} darmowych rozmów',
  freeSolarQuotaTip: 'Dziś zostało darmowych rozmów: {remaining}',
  freeSolarStatusOn: 'Połączono',
  freeSolarStatusInUse: 'Połączono · w użyciu',
  freeSolarStatusOff: 'Nie połączono',
  freeSolarBadgeFree: 'Darmowe',
  freeSolarBadgeKey: 'Własny klucz',
  freeSolarKeyOpen: 'Użyj własnego klucza Upstage',
  freeSolarKeyTitle: 'Klucz API Upstage',
  freeSolarKeyMake: 'Utwórz klucz',
  freeSolarKeyConnect: 'Połącz',
  freeSolarKeyCost: 'Przy własnym kluczu Upstage opłaty obciążają Twoje konto Upstage.',
  freeSolarKeyInUse: 'Twój klucz Upstage · bez dziennego limitu, opłaty z konta Upstage',
  freeSolarKeyDisconnect: 'Odłącz klucz',
  freeSolarKeyInvalid: 'Tego klucza nie można użyć. Sprawdź, czy skopiowano cały klucz.',
  freeSolarKeyNetwork:
    'Nie udało się sprawdzić klucza. Sprawdź połączenie z internetem i naciśnij ponownie.',
  freeSolarOtherAi: 'Inne ustawienia AI',
  freeSolarExhausted:
    'Dzisiejsze {limit} rozmów Solar Free się skończyło. Znów za darmo od {time}.',
  freeSolarStartTitle: 'Zacznij z Solar Free',
  freeSolarStartBody:
    'Bez klucza i rejestracji, do 100 darmowych rozmów dziennie. Długie zadanie może liczyć się jako kilka rozmów. To, co wysyłasz do AI, trafia do Upstage; bez opcjonalnej zgody rozmowy nie są zapisywane.',
  guideOtherFreeTitle: 'Połącz inną darmową AI',
  guideOtherFreeBody: 'Połącz OpenRouter lub Google Gemini.',
  freeSolarSectionTitle: 'Korzystaj za darmo',
  freeSolarSectionBody:
    'Nawet bez subskrypcji możesz połączyć darmową AI i od razu z niej korzystać. Obowiązuje dzienny limit.',
  freeSolarProvidedBy: 'Darmowa AI udostępniana przez Upstage',
  freeSolarOfferTitle: 'Wysłać teraz przez Solar Free?',
  freeSolarOfferBody:
    'Za darmo do 100 rozmów dziennie, bez logowania. Długie zadanie może liczyć się jako kilka rozmów. To, co wyślesz, trafia do Upstage; bez opcjonalnej zgody rozmowy nie są zapisywane.',
  freeSolarOfferSend: 'Wyślij przez Solar Free',
  freeSolarOfferOther: 'Połącz inną AI',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Zbiera: Upstage',
  freeSolarNoticeLead:
    'Aby świadczyć Solar Free, następujące informacje są zbierane automatycznie, niezależnie od Twojej zgody.',
  freeSolarNoticeItems:
    'Dane: informacje o połączeniu (IP), token instalacji aplikacji, zapisy korzystania z usługi\nCel: uwierzytelnianie Solar Free, zarządzanie limitem użycia, zapobieganie nadużyciom\nOkres przechowywania: 1 rok',
  freeSolarPrivacyPolicy: 'Polityka prywatności',
  freeSolarDataLead:
    'Twoje rozmowy są zapisywane tylko wtedy, gdy zgodzisz się na oba punkty poniżej. Bez zgody rozmowy służą tylko do tworzenia odpowiedzi i nie są zapisywane.',
  freeSolarDataAll: 'Zgoda na wszystkie punkty opcjonalne',
  freeSolarDataUse: '[Opcjonalnie] 1. Zgoda na wykorzystanie rozmów',
  freeSolarDataUseDetail:
    'Twoje rozmowy (zapytania i odpowiedzi) są zapisywane i wykorzystywane do diagnostyki usługi, oceny modeli i trenowania modeli.\nOkres przechowywania: 1 rok\nModele, w których treningu je wykorzystano, nie są usuwane.\nMożesz odmówić zgody; odmowa nie ogranicza korzystania z Solar Free.',
  freeSolarDataUseTerms: 'Warunki korzystania z usługi, art. 22',
  freeSolarDataPersonal: '[Opcjonalnie] 2. Zgoda na zbieranie i wykorzystywanie danych osobowych',
  freeSolarDataPersonalDetail:
    'Dane: dane osobowe zawarte w Twoich rozmowach\nCel: diagnostyka usługi, ocena modeli, trenowanie modeli\nDane osobowe, takie jak numery telefonów i adresy e-mail, są maskowane przed zapisaniem.\nOkres przechowywania: 1 rok\nMożesz odmówić zgody; odmowa nie ogranicza korzystania z Solar Free.',
  freeSolarDataDetails: 'Szczegóły',
  freeSolarDataWithdraw:
    'Możesz to wyłączyć w Ustawieniach w dowolnej chwili. Potem nic więcej nie jest zapisywane, a zapisane dane źródłowe są usuwane po 5 dniach.',
  freeSolarDataNoDrive:
    'Dopóki zgoda jest włączona, pliki z Dysku Google nie są wysyłane do Solar Free.',
  freeSolarDataAgreedOn: 'Zgoda wyrażona {date}',
  freeSolarDataWithdrawn:
    'Od teraz nic nie jest zapisywane. Zapisane dane źródłowe zostaną usunięte za 5 dni.',
  freeSolarMinAge:
    'Solar Free jest tylko dla osób, które ukończyły 14 lat. Osoby poniżej 14 lat potrzebują zgody przedstawiciela ustawowego.',
  freeSolarTermsName: 'warunki korzystania z usługi Upstage',
  freeSolarTermsPress: 'Naciskając [{button}], akceptujesz {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
