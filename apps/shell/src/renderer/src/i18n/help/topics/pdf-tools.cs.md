# Nástroje PDF

Okno pro běžné úlohy s PDF, uspořádané podle činnosti. Výsledek se vždy uloží jako nový soubor a původní zůstane beze změny. Všechny nástroje pracují pouze na tomto počítači a nepoužívají AI.

## Jak to funguje

1. Na úvodní obrazovce klikněte na **Nástroje PDF ›** vedle **Otevřít soubor**, nebo otevřete **Nástroje PDF** z karty **Stránka** v editoru PDF. Otevře se samostatné okno.
2. Vyberte úlohu (nebo ji vyhledejte podle názvu), zvolte či přetáhněte potřebné soubory, nastavte možnosti a klikněte na **Uložit jako nový soubor**.
3. Po uložení **Otevřít na kartě** ihned zobrazí výsledek, **Zobrazit ve složce** otevře složku a **Pokračovat s tímto souborem** předá výsledek rovnou dalšímu nástroji.

## Nástroje

| Skupina                | Nástroje                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uspořádání stránek     | Sloučit PDF, Rozdělit PDF, Extrahovat stránky jako PDF, Uspořádat stránky, Střídavé sloučení, Obrátit pořadí, Otočit vše, Odebrat prázdné stránky |
| Příprava k tisku       | Připravit pro oboustranný tisk, Sloučit stránky, Velikost stránky, Rozdělit stránky                                                               |
| Zdobení                | Přidat pozadí                                                                                                                                     |
| Úklid                  | Odebrat poznámky                                                                                                                                  |
| Převést                | Obrázky do PDF, Dokumenty do PDF, Exportovat obrázky, Převodník PDF, Uložit jako text, OCR naskenovaného PDF                                      |
| Velikost a zabezpečení | Zmenšit, Přidat heslo, Odebrat heslo, Opravit soubor, Začernit osobní údaje                                                                       |
| V editoru PDF          | Vodoznak a záhlaví/zápatí, Oříznout stránky, Úpravy, podpis, začernění                                                                            |

Karty ve skupině **V editoru PDF** otevřou vybrané PDF na kartě editoru. Příkaz pak zvolte na pásu karet.

## Dobré vědět

- Nelze přepsat zdrojový soubor ani soubor otevřený s neuloženými změnami.
- Soubory lze do okna přímo přetáhnout. Nástroje pro jedno PDF podporují také **Dávkový režim**, které zpracuje více PDF do jedné výstupní složky (kromě Rozdělit PDF a Začernit osobní údaje).
- Přidáte-li PDF chráněné heslem, zadejte heslo přímo v okně pro odemknutí nešifrované kopie pro tuto úlohu. Soubor bez známého hesla nelze otevřít.
- **Zmenšit** zobrazuje rozpis velikosti (obrázky, písma, proudy, metadata) a podporuje úrovně komprese, cílovou velikost, odstíny šedi, optimalizaci pro web i odstranění metadat.
- **Uspořádat stránky** umožňuje měnit pořadí, otáčet, duplikovat, mazat a vkládat prázdné stránky podle miniatur a kombinovat stránky z více PDF.
- **Dokumenty do PDF** převádí soubory Word, Excel, PowerPoint, HWP, Markdown, HTML, myšlenkové mapy a EPUB do PDF (jednotlivě nebo sloučené). U souborů HTML nebo Markdown odkazujících na vzdálené webové obrázky mohou být tyto adresy během vykreslení staženy, stejně jako při běžném exportu do PDF.
- **OCR naskenovaného PDF** přidává do naskenovaných PDF neviditelnou prohledávatelnou textovou vrstvu pomocí vestavěného offline OCR.
- **Opravit soubor** obnoví pouze části, které lze ještě přečíst. Otevřete nový soubor a zkontrolujte, zda nechybí žádná stránka.
- **Odebrat prázdné stránky** pouze navrhne kandidáty. Odstraní se jen zaškrtnuté stránky a stránka s byť jediným znakem není nikdy navržena.
- **Odebrat poznámky** zachová pole formulářů a odkazy smaže jen při zaškrtnutí. Obsah odstraněných poznámek v novém souboru nezůstane.
- **Rozdělit PDF** umí dělit podle vlastních rozsahů (i sloučit do jednoho souboru), počtu stran, záložek nebo maximální velikosti souboru, s volbou názvů a podsložky.

## Hledání a začernění osobních údajů

**Začernit osobní údaje** najde osobní údaje v PDF s textovou vrstvou, nechá vás projít každý nález a potom zapíše začerněné PDF a textový soubor s pseudonymy. Pracuje jen na tomto počítači a nepoužívá AI ani síť.

- Vyberte druhy, které chcete hledat, a úroveň shody. Jména, která se objevují bez popisku, třeba v záhlaví stránky, nejprve vložte do **Jména k začernění**.
- Korejská jména ze seznamu se najdou i bez příjmení a také když je rozdělí konec řádku nebo mezery. Jména, která jsou zároveň běžnými slovy, například 지원 nebo 하늘, se zobrazí nezaškrtnutá s okolním textem, abyste mohli rozhodnout. Jednoslabičné křestní jméno se samostatně nehledá.
- Nástroj pracuje vždy jen s jedním PDF. **Hledat** projde všechny stránky souboru; než přidáte další, klikněte na **Nová úloha**.
- Kontrolní tabulka ukazuje stranu, druh, hodnotu a poznámku. Jména a adresy jsou označeny jako **Ke kontrole**. **Zobrazit hodnotu** ukáže jednu hodnotu a **Celá tato hodnota** označí nebo odznačí každé místo, kde se vyskytuje.
- Nic se nezačerní samo: odstraní se jen to, co zůstane označené. **Označit další** vám umožní přetáhnout obdélník přes to, co hledání minulo.
- Začerněné PDF nelze vrátit a textový soubor nahradí každou hodnotu značkou jako `{{성명1}}`. Tabulka přiřazení zůstává v paměti, dokud nestisknete **Uložit tabulku**, a nikdy se nezapisuje vedle výsledků.
- Vyčistí se také informace o dokumentu, záložky a přílohy a výsledek se před uložením zkontroluje. Stranu, která je jen obrázek, prohledat nelze a nástroj to řekne, místo aby výsledek označil za čistý.

## Vyzkoušejte pro

| Situace                                                                       | Použité nástroje                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------ |
| Oboustranný tisk více dokumentů najednou, aby každý začínal na lícové straně  | Připravit pro oboustranný tisk → Sloučit stránky |
| Spojení lichých a sudých stránek z jednostranného skeneru do jednoho PDF      | Střídavé sloučení                                |
| Změna pořadí stránek, smazání přebytečných nebo vložení prázdného listu       | Uspořádat stránky                                |
| Převod naskenovaného PDF na prohledávatelné PDF                               | OCR naskenovaného PDF                            |
| Převod souborů Office, HWP, Markdown, HTML, myšlenkových map nebo EPUB do PDF | Dokumenty do PDF                                 |
| Uložení stránek PDF jako obrázků PNG nebo JPG (případně ZIP)                  | Exportovat obrázky                               |
| Převod PDF do Wordu, Excelu, PowerPointu, HWPX, Markdownu nebo EPUB           | Převodník PDF                                    |
| Zmenšení PDF pro splnění limitu přílohy e-mailu                               | Zmenšit                                          |
| Přidání hlavičkového papíru firmy či instituce na každou stránku              | Přidat pozadí                                    |
| Vyčištění komentářů před odesláním zkontrolovaného dokumentu                  | Odebrat poznámky                                 |
| Spojení několika fotek do jednoho PDF s vlastním otočením a kvalitou          | Obrázky do PDF                                   |
| Nedostahované PDF nelze otevřít                                               | Opravit soubor                                   |
