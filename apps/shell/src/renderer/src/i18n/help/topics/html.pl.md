# Edytor HTML

Edytor HTML otwiera pliki .html / .htm w dwóch trybach: **podgląd** (wyrenderowana strona) i **źródło**.

- **Podgląd**: rzeczywiste renderowanie; względne arkusze stylów i obrazy wczytują się obok pliku.
- **Inspektor podglądu**: kliknij, aby zaznaczyć element, kliknij dwukrotnie, aby edytować jego tekst w miejscu, usuń z paska narzędzi oraz Zapytaj AI o zaznaczenie.
- **Slajdy**: strona ze slajdami dostaje po lewej stronie podglądu listę slajdów, rysowaną przez samą stronę; kliknij slajd, aby go pokazać. Edycja, która ponownie wczytuje podgląd, wraca do slajdu, na którym byłeś, a klawisze wpisywane w tekst slajdu nigdy go nie przewracają.
- **Tryb źródła**: edycja HTML; ctrl+F do wyszukiwania, Zastąp wszystko zapisuje przepisany znacznik.
- **Zapisywanie**: wierne bajt w bajt (BOM/CRLF/końcowa nowa linia zachowane); zapis bez zmian nic nie przepisuje.
- **Powiększenie**: ctrl+kółko / gest szczypania zmienia skalę podglądu; ctrl+Z wewnątrz podglądu cofa ostatnią zmianę.
- **Ukryj przed AI**: w trybie źródła prawy przycisk na zaznaczeniu — treść elementu, wartość atrybutu, napisy skryptu — a model widzi zastępczą; wyrenderowana strona nigdy się nie zmienia (szczegóły w rozdziale o panelu AI).

## Edycja slajdów

Lista slajdów po lewej to spis treści samej prezentacji: każda miniatura jest rysowana przez stronę, a wyświetlany slajd jest wyróżniony na liście.

- **Przechodzenie między slajdami**: kliknij miniaturę, a następnie strzałkami (lub Page Up/Page Down, Home/End) pokaż poprzedni, następny, pierwszy lub ostatni slajd. Fokus przesuwa się wraz z listą, a lista przewija się, aby bieżąca miniatura pozostała widoczna.
- **Dodawanie, kopiowanie i usuwanie**: kliknij miniaturę prawym przyciskiem (lub naciśnij Shift+F10 albo klawisz menu), aby wybrać Nowy slajd, Duplikuj, Przesuń w górę, Przesuń w dół i Usuń. Te same czynności mają klawisze: Ctrl/Cmd+M lub Enter dodaje slajd po bieżącym, Ctrl/Cmd+D go duplikuje, Delete lub Backspace usuwa, a Ctrl/Cmd+Shift+strzałka w górę/w dół przesuwa. Możesz też przeciągnąć miniaturę na nowe miejsce; linia pokazuje, gdzie wyląduje, a Escape anuluje przeciąganie. Ostatniego slajdu nie można usunąć.
- **Przesuwanie powiększonego slajdu**: slajd jest rysowany w swoim rozmiarze i skalowany, aby się zmieścić. Po powiększeniu przewijaj albo przytrzymaj Spację (lub środkowy przycisk myszy) i przeciągnij, aby przesunąć widok. Przytrzymanie Spacji pokazuje kursor dłoni; lekkie naciśnięcie Spacji na zwykłej stronie nadal przewija ją w dół.
- **Edycja tekstu i elementów**: kliknij dwukrotnie tekst slajdu, aby edytować go na miejscu; Enter (lub Shift+Enter) wstawia podział wiersza (`<br>`). Elementy można kopiować, wycinać, wklejać i duplikować za pomocą Ctrl/Cmd+C/X/V/D; gdy nic nie jest zaznaczone, wklejona treść trafia do wyświetlanego slajdu. Panel stylów otwiera się jako kolumna obok slajdu, więc nigdy go nie zasłania.
- **Wyszukiwanie i cofanie**: Ctrl/Cmd+F przeszukuje źródło i przechodzi do slajdu z trafieniem; zamknięcie wyszukiwania przywraca poprzedni widok. Cofnij i ponów również przechodzą do slajdu, który zmieniły.
- **Notatki prelegenta**: pasek pod slajdem zawiera notatki wyświetlanego slajdu. Są zapisywane w miejscu notatek samej strony (`data-notes` lub element `aside.notes`, którego prezentacja już używa) i zatwierdzane po kliknięciu gdzie indziej lub naciśnięciu Ctrl/Cmd+Enter. Pasek można zwinąć, a jego górną krawędzią zmienić wysokość.
- **Prezentowanie**: F5 uruchamia prezentację na pełnym ekranie od wyświetlanego slajdu, Ctrl+F5 lub Shift+F5 prezentuje ją na karcie, a Escape lub F5 kończy. Klawisze działają od razu, bez uprzedniego kliknięcia slajdu.

## Pasek narzędzi

Kliknij dowolny element w podglądzie, a nad nim pojawi się pasek narzędzi:

![Pływający pasek narzędzi nad zaznaczonym elementem](img/html-toolbar.png)

- **Plik i historia**: Zapisz, Zapisz jako…, Cofnij, Ponów, Znajdź; przełącznik **Autozapisu** zapisuje zmiany w określonych odstępach czasu.
- Przełącznik **Podgląd / Źródło**; **Prezentuj** pokazuje stronę na pełnym ekranie.
- **Formatowanie**: pogrubienie, pochylenie, zwiększanie i zmniejszanie rozmiaru czcionki; **panel stylów** dla zaznaczonego elementu (kolory i inne).
- **Wstaw**: nagłówek, akapit, tabela, obraz (przez odnośnik), inne.
- **Operacje na obrazie** (z zaznaczonym obrazem): przytnij, **usuń tło**, zastąp, zablokuj proporcje.
- **Operacje na elemencie** (z elementem zaznaczonym w inspektorze podglądu): usuń, zduplikuj, przesuń w górę/w dół.
- **Przycisk AI**: otwiera panel AI; możesz pytać o zaznaczony element.

## Eksportowanie

Menu Plik — wszystko lokalne i wszystko pyta, gdzie umieścić wynik:

- **Eksportuj jako Word…** i **Eksportuj jako PDF…** zapisują prawdziwy plik .docx lub .pdf.
- **Eksportuj jako ODT…** zapisuje plik .odt (tekst OpenDocument) tą samą konwersją co eksport do Worda; jeśli coś się po drodze zmieni lub przepadnie, zobaczysz listę i najpierw to potwierdzisz.
- **Eksportuj jako pojedynczy plik HTML…** zapisuje jeden .html z osadzonymi obrazami. Nie nadpisuje pliku, który masz teraz otwarty, i mówi, ile obrazów nie udało się osadzić.

## Wstaw szkielet

Dla pustej strony **Wstaw ▸ Wstaw szkielet** zapisuje minimalny dokument w trybie standardowym:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Każda część jest tam z jakiegoś powodu — dlatego to polecenie, a nie coś, co się wpisuje:

- **doctype**, bo inaczej podgląd działa w trybie quirks, w którym rozmiary ramek i układ tabel podlegają innym regułom, niż się spodziewasz;
- **`lang`**, bo inaczej czytnik ekranu nie ma języka, w którym miałby czytać stronę, a przeglądarka dobiera czcionkę i sprawdzanie pisowni do złego języka;
- **`charset`**, bo inaczej strona z tekstem niełacińskim może zostać zdekodowana jako mojibake.

Meta viewport celowo nie ma: to renderuje się w panelu pulpitu bez mobilnego viewportu, na który miałby wpływ.

`lang` podąża za językiem interfejsu aplikacji, więc wstawiany szkielet jest tym, pod który twoje narzędzia są już skonfigurowane. Potem możesz go swobodnie edytować.

Ta pozycja pojawia się tylko w trybie edycji i tylko, gdy dokument jest pusty — gdy jest treść, nie ma czegoś, _w co_ wstawić szkielet.

## Edytuj równanie

Wpisuj wizualnie lub edytuj LaTeX. HTML zachowuje źródło do późniejszej edycji.

Wybierz Wstaw równanie na pasku, użyj pola wizualnego, szablonów lub LaTeX i zastosuj. Kliknij zapisaną formułę w podglądzie, aby ją edytować. Aby dodać ją w tekście, zaznacz akapit i wyłącz osobny wiersz; formuła trafi na koniec akapitu.

Wyrażenie, którego nie da się złożyć, nie przepada: formuła zachowuje źródło LaTeX i pokazuje w dokumencie surowy tekst, więc można ją otworzyć ponownie i poprawić.
