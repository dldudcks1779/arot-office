# Umiejętności

Umiejętność to zestaw instrukcji roboczych dla AI. Zapisz raz to, co robisz wciąż od nowa — kroki porządkowania notatek ze spotkania, ton raportu, punkty do sprawdzenia za każdym razem — a potem wywołasz to w panelu AI albo AI samo po to sięgnie, gdy będzie pasować. Umiejętność to folder z plikiem `SKILL.md` w otwartym formacie, więc umiejętność utworzona w GenOffice działa bez zmian także w Claude Code i Codex.

## Włączanie i wyłączanie umiejętności

**Ustawienia ▸ Umiejętności** pokazuje umiejętności na tym komputerze, pogrupowane według pochodzenia. Każda umiejętność jest pokazana pod swoją nazwą, tak jak w agentach programistycznych. Polem wyszukiwania u góry znajdziesz umiejętność po nazwie lub opisie. Twoja umiejętność, która ma tytuł, pokazuje ten tytuł na tej liście, na liście `/` i na znacznikach, a nazwa jest obok małą czcionką. Możesz też szukać po tytule. Nazwa nadana przez aplikację (`skill-…`) nie jest pokazywana obok tytułu.

| Pochodzenie                    | Co zawiera                                                              | Na początku |
| ------------------------------ | ----------------------------------------------------------------------- | ----------- |
| **Wbudowane**                  | Umiejętności dostarczane z GenOffice                                    | Włączone    |
| **Moje umiejętności**          | Umiejętności dodane lub utworzone przez ciebie (`~/.ieumoffice/skills`) | Włączone    |
| **Folder umiejętności Claude** | Umiejętności z `~/.claude/skills`                                       | Wyłączone   |
| **Wtyczki Claude**             | Umiejętności zainstalowanych wtyczek Claude                             | Wyłączone   |
| **Folder umiejętności Codex**  | Umiejętności z `~/.agents/skills`                                       | Wyłączone   |

- Przełącznik włącza lub wyłącza umiejętność. To samo ustawienie obowiązuje w panelu AI każdego edytora, w Ask AI na stronie głównej i w oknie agenta.
- Dla włączonej umiejętności wybierz **Decyduje AI** lub **Tylko na wezwanie**. Na początku ustawione jest Decyduje AI. Przy Tylko na wezwanie umiejętność jest używana tylko wtedy, gdy sam ją wywołasz. Przy wyłączonej umiejętności ten wybór zostaje, przygaszony, więc można go ustawić przed ponownym włączeniem.
- Umiejętności z różnych źródeł mogą mieć tę samą nazwę. Rozróżnisz je po etykiecie pochodzenia w każdym wierszu. Gdy dwie umiejętności o tej samej nazwie są włączone, na liście `/` widać i używana jest tylko jedna: pierwsza w kolejności Moje umiejętności, Wbudowane, Folder umiejętności Claude, Folder umiejętności Codex, Wtyczki Claude. W wierszu drugiej jest podane, która umiejętność jest używana zamiast niej.
- W menu dodatkowych opcji są **Pokaż zawartość**, **Edytuj** (tylko moje umiejętności), **Eksportuj (zip)** (tylko moje umiejętności) i **Otwórz folder**. Wbudowane umiejętności nie mają pozycji **Otwórz folder**. **Gdzie używać** otwiera od razu miejsce wyboru edytorów, w których umiejętność jest używana.
- Moje umiejętności znajdują się w folderze `~/.ieumoffice/skills`. W systemie Windows jest to `C:\Users\<nazwa użytkownika>\.ieumoffice\skills`. **Otwórz folder** w menu dodatkowych opcji otwiera folder umiejętności.
- **Przenieś do kosza** przenosi jedną z moich umiejętności do systemowego kosza, skąd można ją przywrócić. Jeśli umiejętność o tej samej nazwie z innego źródła jest wyłączona, potwierdzenie pokazuje zaznaczone pole do jej ponownego włączenia. Odznacz je, aby pozostała wyłączona.
- Wbudowanej umiejętności się nie usuwa, tylko ukrywa: wybierz **Ukryj**. **Pokaż ponownie** na dole listy przywraca ją w stanie początkowym.
- Aby zmienić umiejętność wbudowaną lub pochodzącą z innego programu, wybierz **Kopiuj do moich umiejętności**. Kopia pojawia się w moich umiejętnościach, a oryginał zostaje wyłączony.
- Gdy eksportujesz umiejętność z szablonem, do pliku zip trafia też dokument szablonu. Przed eksportem sprawdź, czy dokument nie zawiera danych osobowych.
- **Eksportuj kilka** u góry strony umieszcza zaznaczone umiejętności w jednym pliku zip, każdą w osobnym folderze. Odbiorca dodaje ten zip tak samo jak każdy inny zip z umiejętnością i może wybrać, które z jego umiejętności zainstalować.

## Dodawanie umiejętności

1. W **Ustawienia ▸ Umiejętności** kliknij **Dodaj**.
2. Wybierz **Z folderu**, **Z pliku zip**, **Z wklejonego tekstu** lub **Z linku GitHub**. W przypadku wklejonego tekstu wklej cały `SKILL.md` od jego pierwszego wiersza `---` i kliknij **Podgląd**. W przypadku GitHub wpisz adres publicznego repozytorium, `owner/repo` albo stronę umiejętności w skills.sh i kliknij **Znajdź**.
3. Sprawdź w podglądzie znalezione umiejętności. Podgląd pokazuje liczbę i rozmiar plików, to, czy są skrypty, adresy internetowe w tekście, plik licencji oraz wiersze warte przeczytania przed instalacją. **Pokaż zawartość** pod umiejętnością otwiera tekst jej `SKILL.md` i jej pliki tekstowe, żeby przeczytać je przed instalacją.
4. Zaznacz tylko te umiejętności, które chcesz zainstalować, i kliknij **Zainstaluj**. Zainstalowane umiejętności są od razu włączone.

Pod podglądem zawsze widnieje: „Instaluj umiejętności tylko z zaufanych źródeł. Umiejętność przekazuje AI instrukcje, a w oknie agenta może uruchamiać skrypty”. Umiejętność z nieznanego źródła przeczytaj, zanim ją zainstalujesz.

- Jeśli w moich umiejętnościach jest już jedna o tej samej nazwie, wybierz w tym wierszu **Zastąp** lub **Pomiń**. **Zastąp** zachowuje ustawienia umiejętności: włączona lub nie, Decyduje AI / Tylko na wezwanie oraz gdzie jest używana.
- Możesz też upuścić plik zip umiejętności lub plik `SKILL.md` na dowolne okno GenOffice. Otworzy się **Ustawienia ▸ Umiejętności** z tym samym podglądem. Zip jest traktowany jako umiejętność, gdy `SKILL.md` leży na jego najwyższym poziomie albo każdy folder najwyższego poziomu zawiera taki plik; przy każdym innym zipie upuszczonym osobno **Ustawienia ▸ Umiejętności** pokazują „Nie znaleziono umiejętności”. Plik `SKILL.md` trafia sam: umiejętność z dodatkowymi plikami spakuj do zipa.
- **Wiersze warte przeczytania przed instalacją** to wiersze, które proszą AI o zignorowanie wcześniejszych instrukcji, ukrycie czegoś przed tobą lub pobranie instrukcji z zewnętrznego adresu, a także ścieżki `../` wskazujące poza folder umiejętności. Przy każdym widać plik i numer wiersza. Nie blokują instalacji, a umiejętność bez takich wierszy nie jest przez to bezpieczna.
- Przy pobieraniu z GitHub GenOffice łączy się tylko z `github.com`, `api.github.com` i `codeload.github.com` i nie wysyła żadnych danych logowania. Jeśli archiwum jest za duże albo nie przejdzie kontroli bezpieczeństwa, nic nie zostanie zainstalowane.
- Strona umiejętności w skills.sh (`https://skills.sh/owner/repo/skill`) jest odczytywana jako ta umiejętność w repozytorium GitHub `owner/repo`. GenOffice nie łączy się ze skills.sh.
- **Nowa umiejętność** otwiera pusty edytor, w którym sam wpisujesz nazwę, opis i instrukcje. Pole **Tytuł** na samej górze przyjmuje tytuł w dowolnym języku; nazwa jest wypełniana na podstawie tytułu i można ją zmienić. Jeśli włączona umiejętność z innego źródła ma tę samą nazwę, przed zapisaniem pojawi się pytanie, a zapisanie wyłączy tamtą umiejętność. Jeśli tytuł nie zawiera liter łacińskich ani cyfr, nazwa zostaje wypełniona jako `skill-` z kilkoma znakami. Nazwy używają inne programy i wywołanie przez `/`, więc można ją zostawić bez zmian.

## Sprawdzanie aktualizacji

- W przypadku umiejętności zainstalowanej z GitHub polecenie **Sprawdź aktualizacje** w menu dodatkowych opcji szuka nowej treści. GenOffice łączy się z GitHub dopiero po kliknięciu.
- Jeśli nic się nie zmieniło, pojawia się „Aktualna”. Jeśli coś się zmieniło, przejrzyj zmienione pliki i podgląd, a potem kliknij **Aktualizuj**.
- Jeśli po instalacji sam edytowałeś umiejętność, pojawia się też „Twoje zmiany zostaną utracone”.
- Aktualizacja zachowuje stan włączenia umiejętności, wybór między Decyduje AI a Tylko na wezwanie oraz to, gdzie jest używana.

## Powrót do wcześniejszej wersji

Gdy edytujesz własną umiejętność, instalujesz w jej miejsce inną o tej samej nazwie albo ją aktualizujesz, poprzednia wersja zostaje zachowana. Nie trafia do kosza.

- **Wcześniejsze wersje** na dole okna **Pokaż zawartość** lub **Edytuj** pokazuje zachowane wersje, od najnowszej, wraz z tym, kiedy i dlaczego każdą zachowano, oraz jej rozmiarem.
- **Pokaż różnice** pokazuje, które wiersze `SKILL.md` wróciłyby, które by zniknęły i które inne pliki by się zmieniły.
- **Wróć do tej wersji** przywraca pliki tej wersji dokładnie takie, jakie były. Obecna wersja też zostaje zachowana, więc można do niej wrócić. To, czy umiejętność jest włączona i kiedy jest używana, pozostaje bez zmian.
- Zachowane wersje pozostają, dopóki ich nie usuniesz. **Usuń** usuwa jedną na stałe.
- Wersje znajdują się w folderze `~/.ieumoffice/skill-history`. **Przenieś do kosza** dla umiejętności przenosi do kosza także jej zachowane wersje.

## Wywoływanie umiejętności w panelu AI

1. Wpisz `/` lub `$` na początku pola wpisywania AI albo zaraz po spacji. Pojawi się lista włączonych umiejętności.
2. Pisz dalej, aby zawęzić listę. Na przykład `/meet` znajduje `meeting-minutes`. Działają też słowa z opisu, więc znajdzie ją także `/prot`.
3. Wybierz umiejętność strzałkami i naciśnij Enter lub Tab. Umiejętność staje się etykietą nad polem wpisywania.
4. Napisz, czego chcesz, i wyślij. GenOffice dołącza do prośby treść umiejętności.

- W panelu AI Excela `$` otwiera listę tylko na samym początku pola wpisywania, żeby nie przeszkadzać w adresach komórek takich jak `$A$1`.
- Możesz dodać kilka etykiet i usunąć jedną przez ×. Esc tylko zamyka listę; nie zatrzymuje działania AI.
- **Zarządzaj umiejętnościami…** na dole listy otwiera **Ustawienia ▸ Umiejętności**.
- Etykiety zostają przy wysłanej wiadomości i w zapisanej rozmowie. Gdy otworzysz rozmowę ponownie i znów coś wyślesz, aktualna treść umiejętności zostanie odczytana na nowo. Umiejętność, która w międzyczasie została usunięta lub wyłączona, ma na etykiecie napis „Brak”.
- Jeśli tekst umiejętności do wysłania jest za długi, pojawia się „Umiejętności są za duże, by wysłać je razem” i nic nie zostaje wysłane.

## Umiejętności, których AI używa samo

- Nazwy i opisy włączonych umiejętności ustawionych na Decyduje AI trafiają do AI w postaci listy. Gdy któraś pasuje do prośby, AI pobiera jej treść i z niej korzysta.
- Gdy AI użyje umiejętności, w rozmowie pojawia się „Użyto umiejętności 〈nazwa〉”.
- AI decyduje na podstawie opisu, czy użyć umiejętności. Opis, który mówi, kiedy umiejętność ma być używana, pomaga mu dobrze wybrać.

## Tworzenie umiejętności na prośbę

1. W panelu AI napisz na przykład „Zapisz jako umiejętność to, co właśnie zrobiliśmy” albo „Utwórz umiejętność, która pisze raporty w naszym stylu”.
2. AI wyłuskuje kroki i reguły warte powtarzania i pokazuje kartę **Nowa umiejętność**. Wartości użyte tylko ten jeden raz, takie jak imiona i daty, nie trafiają do instrukcji.
3. Sprawdź i popraw na karcie nazwę, opis i instrukcje. Nazwa jest widoczna na liście umiejętności i to ją wpisujesz po `/`: małe litery angielskie, cyfry i łączniki. W polu **Tytuł** nad nazwą wpisuje się tytuł widoczny na liście, w dowolnym języku.
4. Kliknij **Zapisz**. Nowa umiejętność trafia do moich umiejętności, zostaje włączona i od razu pojawia się na liście `/`.

- Żaden plik nie zostanie zapisany, dopóki nie klikniesz **Zapisz**. Jeśli klikniesz **Anuluj**, rozmowa zachowa ją tylko jako „Niezapisana propozycja umiejętności”.
- Możesz też poprosić o zmianę istniejącej umiejętności, na przykład „Zmień umiejętność protokołu tak, jak to u nas wygląda”. Karta ma wtedy tytuł **Zmień umiejętność**. Jedna z moich umiejętności zostaje nadpisana przez **Zastąp**; umiejętność wbudowana lub z innego programu jest zapisywana jako kopia w moich umiejętnościach, a oryginał zostaje wyłączony.

## Wybór, gdzie używać umiejętności

Umiejętność pasującą tylko do jednego rodzaju dokumentu, na przykład do stylizowania slajdów albo porządkowania arkusza, można pokazywać tylko w panelu AI tego edytora. W pozostałych edytorach lista `/` i lista umiejętności, których AI używa samo, są krótsze, więc AI częściej wybiera właściwą umiejętność.

- Dla mojej umiejętności otwórz **Edytuj** i w sekcji **Gdzie używać** wybierz **Wszystkie edytory** albo **Tylko te edytory**. Wybrane edytory są zapisywane w pliku umiejętności, więc idą za nią przy eksporcie i przeniesieniu do innego programu. **Tylko te edytory** zaczyna się bez zaznaczonych edytorów; **Zaznacz wszystkie** i **Odznacz wszystkie** zmieniają wszystkie naraz.
- Dla umiejętności wbudowanej lub z innego programu zmień to w sekcji **Gdzie używać** w **Pokaż zawartość**. Wybór jest zapisywany tylko w ustawieniach tego komputera; plik umiejętności się nie zmienia.
- Umiejętność, która nie jest używana we wszystkich edytorach, pokazuje to w swoim wierszu, na przykład „Używana w: Prezentacja”.
- Gdy AI tworzy umiejętność pasującą tylko do jednego formatu, proponuje też, gdzie jej używać; w przeciwnym razie zostawia wszystkie edytory. Przed zapisaniem możesz to zmienić w sekcji **Gdzie używać** na karcie.
- Zapytaj AI na stronie głównej i okno agenta używają wszystkich włączonych umiejętności, niezależnie od ustawienia, gdzie ich używać.

## Dodawanie dokumentu jako szablonu

Gdy tworzysz umiejętność w panelu AI edytora, bieżący dokument może dołączyć do niej jako szablon. Zaznacz na karcie **Zapisz też ten dokument jako szablon**, a przycisk zamieni się w dwa.

- **Utwórz pusty szablon**: kopia dokumentu otwiera się w nowej karcie „Podgląd szablonu - 〈tytuł〉”, a AI w tej karcie czyści wpisane wartości, takie jak imiona, daty i dane osobowe. Przejrzyj kartę, popraw resztę ręcznie i kliknij **Zapisz tę kartę jako szablon**; karta w takim stanie, w jakim jest w tej chwili, staje się szablonem.
- **Zapisz dokument bez zmian**: zapisuje bieżący dokument jako szablon bez żadnych zmian. Jeśli dokument ma fragmenty ukryte przed AI, ten przycisk jest zablokowany, żeby ukryta treść nie trafiła do szablonu w niezmienionej postaci.
- Szablon jest przechowywany jako kopia dokumentu w folderze umiejętności. Oryginalny dokument się nie zmienia.

## Używanie umiejętności z szablonem

- Umiejętność z szablonem ma na liście oznaczenie **Zawiera szablon**.
- Wywołaj ją jako etykietę i wyślij, a kopia szablonu otworzy się jako nowy dokument bez tytułu; AI w tej karcie zajmie się twoją prośbą. W pierwotnym panelu zostaje „Praca z szablonem trwa w nowej karcie” i **Przejdź do karty**.
- Gdy AI samo wybierze umiejętność z szablonem, karta nie otwiera się od razu. Zamiast tego rozmowa pokazuje przycisk **Otwórz nowy dokument z tego szablonu**.
- Wywołana w dokumencie, który ma już treść, najpierw pyta, gdzie pracować, zamiast od razu otwierać kartę. **Zrób to w tym dokumencie** zmienia bieżący dokument według umiejętności bez nowej karty (plik szablonu nie jest otwierany). **Nowy dokument z szablonu (dołącz ten)** otwiera kopię szablonu w nowej karcie i wysyła bieżący dokument do panelu AI tej karty jako załącznik. Żeby go dołączyć, bieżący dokument musi być zapisany. Jeśli nigdy nie był zapisany albo ma niezapisane zmiany, panel o tym mówi, a **Otwórz bez dołączania** otwiera kopię bez niego. Przycisk, który pojawia się, gdy AI sama użyje umiejętności z szablonem, także dołącza dokument z treścią. Edytory Markdown i PDF nie przyjmują załączników, więc do szablonu otwieranego w nich nic nie jest dołączane.
- Miejsce nowego dokumentu zwykle wybierasz przy pierwszym zapisie. Edytory Markdown i HTML zapisują jednak jak dotąd do folderu domyślnego. Sam plik szablonu pozostaje bez zmian.

## Umiejętności ze skryptami

- W zwykłym panelu AI i w Ask AI na stronie głównej skrypty umiejętności nigdy nie są uruchamiane. Do AI trafia tylko tekst umiejętności.
- Umiejętność ze skryptami ma oznaczenie **Zawiera skrypty · w pełni działa w oknie agenta**, a po dodaniu jej jako etykiety pojawia się „Skrypty tej umiejętności nie są uruchamiane w zwykłym panelu AI”. Wysyłanie nie jest blokowane.
- `hangeul-gosu` nie ma tego oznaczenia, a w panelu AI edytora Hangul komunikat się nie pojawia. Tam aplikacja sama tworzy dokument za pomocą dołączonego Pythona.
- Aby skorzystać też ze skryptów, wywołaj umiejętność w oknie agenta. Zobacz [Tryb agenta](help://agent-mode).

## Wbudowane umiejętności

| Umiejętność                   | Co robi                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meeting-minutes`             | Zamienia notatki ze spotkania w protokół z decyzjami i zadaniami do wykonania                                                                                                                                                                                                                                           |
| `internal-comms`              | Pisze ogłoszenia, biuletyny, raporty z postępów, FAQ i inne teksty wewnętrzne                                                                                                                                                                                                                                           |
| `humanizer`                   | Wyszukuje sformułowania brzmiące jak pisane przez AI i wygładza je                                                                                                                                                                                                                                                      |
| `copy-editing`                | Przechodzi przez napisany przez ciebie tekst angielski, by był jaśniejszy i zwięźlejszy                                                                                                                                                                                                                                 |
| `find-skills`                 | Znajduje w oknie agenta potrzebne umiejętności i proponuje ich instalację                                                                                                                                                                                                                                               |
| `administration-report`       | Dopasowuje raport do wytycznych koreańskiego ministerstwa spraw wewnętrznych: zdania opisowe, stała numeracja, czcionki dostępne wszędzie, proste tabele                                                                                                                                                                |
| `administration-report-draft` | Pisze raport administracyjny od zera w formacie ministerstwa: sekcje, numeracja Ⅰ·1·가, zdania opisowe, tytuły tabel i dostępne czcionki                                                                                                                                                                                |
| `docx`                        | Działa tylko w oknie agenta. Uruchamia skrypty, aby tworzyć, edytować i odczytywać pliki .docx w folderze projektu. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak LibreOffice lub pandoc                                          |
| `pptx`                        | Działa tylko w oknie agenta. Uruchamia skrypty, aby tworzyć, edytować i odczytywać pliki .pptx w folderze projektu. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak LibreOffice lub Poppler                                         |
| `xlsx`                        | Działa tylko w oknie agenta. Uruchamia skrypty, aby tworzyć i edytować pliki .xlsx w folderze projektu oraz przeliczać formuły. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak LibreOffice                                         |
| `pdf`                         | Działa tylko w oknie agenta. Uruchamia skrypty, aby odczytywać, scalać i dzielić pliki .pdf w folderze projektu oraz wypełniać formularze. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak Poppler lub qpdf                         |
| `hangeul-gosu`                | Tworzy dokumenty Hangul (.hwpx) ze starannym układem: raporty, plany, pisma urzędowe, ogłoszenia, biuletyny i karty pracy. Wypełnia też otrzymane formularze i sprawdza treść, liczby oraz wydruk. Wszystko, czego potrzebuje, jest w aplikacji, więc nie trzeba niczego doinstalowywać                                 |
| `hwp-document`                | Pisze od zera nowy dokument .hwp lub .hwpx: dobiera układ raportu, planu, ogłoszenia, pisma urzędowego lub protokołu, pisze stylem dokumentu i sprawdza wynik                                                                                                                                                           |
| `hwp-worksheet`               | Tworzy w dokumencie Hangul sprawdzian kształtujący, kartę pracy lub krótki quiz: pytania powiązane z celami nauki, błędne odpowiedzi ujawniające nieporozumienia, układ A4 z linią na imię i liniami na odpowiedzi oraz stronę z odpowiedziami, która wyjaśnia każdą błędną odpowiedź                                   |
| `school-documents`            | Pisze w dokumencie Hangul dokumenty administracji szkolnej (projekty decyzji i pisma urzędowe, plany, listy do rodziców, sprawozdania z wyników, protokoły): pyta o potrzebne fakty, zostawia nieznane jako ○○, zapisuje daty, godziny, kwoty i załączniki według oficjalnych zasad oraz sprawdza obliczenia w budżecie |
| `mindmap`                     | Buduje mapę myśli z tematu lub materiałów: od trzech do siedmiu zrównoważonych głównych gałęzi, krótkie tytuły ze szczegółami w notatkach i sprawdzenie struktury na końcu                                                                                                                                              |
| `diagram`                     | Rysuje czytelny diagram: dobiera właściwy typ, trzyma jeden kierunek, krótkie etykiety i niewiele kolorów, a potem sprawdza nakładanie się i luźne kształty                                                                                                                                                             |
| `html-document`               | Tworzy dokument HTML, który dobrze się czyta na ekranie i czysto drukuje: najpierw ustala czytelnika, długość i papier, potem sprawdza strony i treść                                                                                                                                                                   |

`copy-editing` jest przeznaczona do angielskich tekstów marketingowych. `find-skills` działa tylko w oknie agenta. W oknie **Pokaż zawartość** wbudowanej umiejętności opis jest w języku interfejsu, a instrukcje to tekst przekazywany AI, pokazany bez zmian (po angielsku). `docx`, `pptx`, `xlsx` i `pdf` działają tylko w oknie agenta; uruchamiają skrypty za pomocą Pythona i pakietów dołączonych do aplikacji, a niektóre kroki wymagają zainstalowania na tym komputerze programów takich jak LibreOffice, pandoc lub Poppler. `hwp-document`, `mindmap`, `diagram` i `html-document` są używane tylko w edytorze, dla którego każda z nich została napisana. `hangeul-gosu` tworzy dokumenty Hangul w panelu AI edytora Hangul i w oknie agenta. Wszystko, czego potrzebuje, jest w aplikacji, więc nie trzeba niczego doinstalowywać. Dawne umiejętności Hangul `hwp-document`, `hwp-worksheet`, `school-documents` i `hwp-official-prose` zostały do niej włączone i nie ma ich już na liście; wracają tylko wtedy, gdy aplikacja nie może użyć dołączonego Pythona. W edytorze Hangul ustępują jej też `administration-report` i `administration-report-draft`. Arkusze egzaminacyjne nadal powstają z `hwp-exam-paper`. Jeśli wyłączysz lub ukryjesz `hangeul-gosu`, starsze umiejętności Hangul i dwie umiejętności administracyjne także wrócą do edytora Hangul.

## W oknie agenta

- Okno agenta stosuje te same ustawienia włączenia z **Ustawienia ▸ Umiejętności**, a umiejętności wywołujesz w jego polu wpisywania tak samo, przez `/` lub `$`.
- Umiejętności z `.claude/skills` i `.agents/skills` w folderze projektu są używane w tej sesji bez włączania.
- Lista umiejętności zostaje ustalona na początku sesji. Jeśli w trakcie sesji włączysz lub wyłączysz umiejętności, pojawi się „Zmienione umiejętności obowiązują od następnej sesji”.
- Gdy agent tworzy umiejętność, w oknie pojawia się ta sama karta. Jako szablon wybierz jeden z dokumentów otwartych w kartach albo plik z folderu projektu.
- Gdy agent znajdzie umiejętność wartą zainstalowania, pojawia się propozycja instalacji. Otwórz ją przez **Otwórz podgląd** i sam kliknij **Zainstaluj**; w przeciwnym razie nic nie zostanie zainstalowane. Zainstalowana umiejętność jest dostępna od następnej sesji.
