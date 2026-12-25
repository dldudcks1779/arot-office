# Notatka głosowa: nagrywanie i czytanie, kto co powiedział

Notatka głosowa nagrywa spotkanie, wywiad lub wykład i zamienia je na tekst z podziałem na mówiące osoby. Wszystko dzieje się na twoim komputerze, a dźwięk nie jest nigdzie wysyłany.

![Ekran początkowy: mikrofon, poziom dźwięku i język mowy](img/voice-start.png)

## Nagrywanie

- Na ekranie głównym wybierz **Notatka głosowa** i powiedz coś. Jeśli pasek się porusza, mikrofon działa. Potem naciśnij **Rozpocznij nagrywanie**. Najpierw uprzedź wszystkich obecnych.
- Podczas nagrywania pisz w szerokim polu **Notatki**. Enter zaczyna nowy akapit, a każdy akapit zachowuje czas, w którym go rozpoczęto. Shift+Enter tylko łamie wiersz. **Dodaj znacznik** zaznacza tę chwilę.
- Na koniec naciśnij **Zakończ nagrywanie**. Po wybraniu **Później** nagranie czeka na ekranie głównym w sekcji **Niezapisane nagrania**, dopóki go tam nie usuniesz.
- **Nagraj ciąg dalszy** dodaje dalszą część na końcu otwartej notatki.
- **Otwórz plik audio** tworzy notatkę z nagrania, które już masz, na przykład z telefonu. Otwiera pliki m4a, mp3, wav, aac, flac, ogg, opus, webm i mp4. Pierwotny plik się nie zmienia.

## Kiedy nagrywanie trwa, a kiedy się zatrzymuje

| Co się dzieje                                                                              | Co robi nagrywanie                                                                                                   |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Pracujesz w innej karcie albo zamykasz kartę lub okno i wybierasz **Kontynuuj nagrywanie** | Trwa dalej. Przycisk **Trwa nagrywanie** u góry prowadzi z powrotem.                                                 |
| Aplikacja ulega awarii                                                                     | Trwa dalej, a aplikacja otwiera się ponownie.                                                                        |
| Mikrofon zostaje odłączony                                                                 | Trwa dalej z innym mikrofonem i pokazuje, z którym.                                                                  |
| Z mikrofonu nie dochodzi dźwięk                                                            | Trwa dalej i informuje o tym. W tym komunikacie można wypróbować inny mikrofon.                                      |
| Komputer przechodzi w stan uśpienia albo zamykasz laptopa                                  | Zatrzymuje się. Jeśli komputer wybudzi się w ciągu 10 minut, rusza dalej samo. Później najpierw pojawia się pytanie. |
| Komputer zostaje wyłączony                                                                 | Kończy się. To, co nagrano do tej chwili, pozostaje.                                                                 |
| Dysk jest pełny                                                                            | Zostaje zapisane i kończy się. Wcześniej pojawia się ostrzeżenie.                                                    |

## Zamiana na tekst

- Za pierwszym razem pojawia się pytanie o pobranie modeli mowy, około 500 MB. Potem działa to bez internetu.
- Rozumiane jest 14 języków, w tym angielski, koreański, japoński i chiński, a rozróżnianych jest do 8 osób.
- Czas przepisywania zależy od komputera. W tym czasie możesz pracować dalej i poprawiać tekst, który już jest.
- Komputer podłączony do prądu i z zapasem pamięci (łącznie co najmniej 16 GB) zaczyna już w trakcie nagrywania. Dzięki temu nawet długie nagranie ma tekst wkrótce po zakończeniu.
- Tekst nie jest doskonały. Nazwiska, liczby i miejsca, w których kilka osób mówi naraz, często są błędne. Naciśnij czas obok akapitu, aby słuchać od tego miejsca.

## Poprawianie tekstu i osób

![Notatka: po lewej mówiący i zapiski, po prawej tekst, na dole odtwarzacz](img/voice-note.png)

- Wpisz imię na liście mówiących, a zmieni się ono w całym tekście. Naciśnij imię w tekście, aby zmienić osobę, która powiedziała ten akapit.
- Zapiski i znaczniki stoją w tekście przy swoim czasie. Wyłącz **Zapiski w tekście**, aby zostały tylko na liście po lewej.
- Jeśli jedna osoba została uznana za dwie, naciśnij **Połącz** i wybierz obie. Jeśli notatka informuje, że dwie osoby brzmią jak jedna, najpierw ich posłuchaj, a potem zdecyduj.
- F8 odtwarza i wstrzymuje, F7 cofa o 5 sekund, a F9 przesuwa do przodu. Ctrl+F znajduje i zamienia słowa.
- **Transkrybuj ponownie** w menu notatki zastępuje cały tekst, na przykład po wybraniu innego języka. Cofnięcie przywraca poprzedni tekst.

## Tworzenie dokumentów i wysyłanie notatki

- **Utwórz dokument** tworzy dokument HWP, Word lub Excel, Markdown, zwykły tekst, CSV albo napisy, z imionami, czasami i zapiskami lub bez nich. W Excelu i CSV każda wypowiedź to jeden wiersz, a początek, koniec, osoba i słowa są w osobnych kolumnach.
- Aby przekazać notatkę komuś innemu, wybierz **Notatka głosowa** w tym samym oknie. **Tylko tekst** pomija dźwięk. Twoja własna notatka się nie zmienia.
- Plik notatki zawiera dźwięk, tekst i twoje zapiski. Kto ma plik, może go odsłuchać.
- **Usuń dźwięk, zostaw tekst** znacznie zmniejsza plik. Tego nie można cofnąć, a potem nie da się już odsłuchać notatki ani transkrybować jej ponownie.

## Pomoc AI

- [Panel AI](help://ai-panel) może napisać protokół, wypisać ustalenia i poprawić źle usłyszane słowa. Jeden przycisk cofa wszystko, co zmieniła odpowiedź.
- Możesz też poprosić o transkrypcję w pliku Excel lub Word. AI nie pisze tekstu od nowa: aplikacja tworzy plik słowo w słowo.
- Wysyłany jest tylko tekst, gdy wysyłasz wiadomość, do wybranej przez ciebie AI. Dźwięk nigdy nie jest wysyłany.

## Jeszcze niemożliwe

- Tekst pojawiający się już w trakcie mówienia.
- Nagrywanie drugiej strony spotkania online. Nagrywane jest tylko to, co słyszy mikrofon.
- Zamiana mowy na tekst na komputerach Windows z procesorem ARM. Nagrywanie i odsłuchiwanie tam działa.
