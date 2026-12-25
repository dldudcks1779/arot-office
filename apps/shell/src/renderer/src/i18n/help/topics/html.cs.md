# Editor HTML

Editor HTML otevírá soubory .html / .htm ve dvou režimech: **náhled** (vykreslená stránka) a **zdroj**.

- **Náhled**: skutečné vykreslování; relativní styly a obrázky se načítají vedle souboru.
- **Inspektor náhledu**: kliknutím vyberete prvek, dvojklikem upravíte jeho text přímo na místě, tlačítko na liště jej odstraní a Zeptat se AI se zeptá na výběr.
- **Snímky**: stránka se snímky dostane vlevo od náhledu seznam snímků, které kreslí sama stránka; kliknutím snímek zobrazíte. Úprava, která náhled znovu načte, se vrátí na snímek, na kterém jste byli, a klávesy psané do textu snímku nikdy snímek nepřepnou.
- **Režim zdroje**: úprava HTML; ctrl+F hledá, Nahradit vše uloží přepsané značky.
- **Ukládání**: věrné bajt po bajtu (BOM/CRLF/závěrečný řádek se zachovávají); uložení bez změn nic nepřepíše.
- **Přiblížení**: ctrl+kolečko / štípek mění měřítko náhledu; ctrl+Z uvnitř náhledu zruší poslední úpravu.
- **Skrýt před AI**: v režimu zdroje pravý klik na výběr — obsah prvku, hodnota atributu, řetězce skriptu — a model vidí zástupný text; vykreslená stránka se nemění (detaily v kapitole o AI panelu).

## Úprava snímků

Seznam snímků vlevo je vlastní osnova prezentace: každý náhled kreslí sama stránka a zobrazený snímek je v seznamu zvýrazněný.

- **Pohyb mezi snímky**: klikněte na náhled a pak šipkami (nebo Page Up/Page Down, Home/End) zobrazte předchozí, další, první nebo poslední snímek. Fokus se posouvá se seznamem a seznam se posouvá, aby zůstal aktuální náhled vidět.
- **Přidání, kopírování a mazání**: klikněte na náhled pravým tlačítkem (nebo stiskněte Shift+F10 či klávesu nabídky) pro Nový snímek, Duplikovat, Posunout nahoru, Posunout dolů a Odstranit. Stejné akce mají i klávesy: Ctrl/Cmd+M nebo Enter přidá snímek za aktuální, Ctrl/Cmd+D ho duplikuje, Delete nebo Backspace ho odstraní a Ctrl/Cmd+Shift+nahoru/dolů ho posune. Náhled můžete také přetáhnout na nové místo; čára ukazuje, kam dopadne, a Escape přetažení zruší. Poslední snímek nelze odstranit.
- **Posouvání zvětšeného snímku**: snímek se kreslí ve své velikosti a zmenší se tak, aby se vešel. Po zvětšení můžete posouvat obsahem, nebo podržet mezerník (či prostřední tlačítko myši) a tažením pohled posunout. Při podrženém mezerníku se ukáže kurzor ruky; na běžné stránce mezerník stále posune stránku dolů.
- **Úprava textu a prvků**: dvojklikem upravíte text snímku přímo na místě; Enter (nebo Shift+Enter) vloží zalomení řádku (`<br>`). Prvky lze kopírovat, vyjímat, vkládat a duplikovat pomocí Ctrl/Cmd+C/X/V/D; když nic není vybráno, vložený obsah jde dovnitř zobrazeného snímku. Panel stylů se otevře jako sloupec vedle snímku, takže ho nezakryje.
- **Hledání a vracení změn**: Ctrl/Cmd+F hledá ve zdroji a přeskočí na snímek, který obsahuje shodu; zavřením hledání se pohled vrátí tam, kde byl. Zpět a znovu také přeskočí na snímek, který změnily.
- **Poznámky přednášejícího**: pruh pod snímkem obsahuje poznámky zobrazeného snímku. Ukládají se na místo poznámek vlastní stránce (`data-notes` nebo prvek `aside.notes`, jak je prezentace už používá) a potvrdí se kliknutím jinam nebo stiskem Ctrl/Cmd+Enter. Pruh lze sbalit a jeho horní hranou změnit výšku.
- **Prezentování**: F5 spustí prezentaci na celou obrazovku od zobrazeného snímku, Ctrl+F5 nebo Shift+F5 ji spustí v kartě a Escape nebo F5 ji ukončí. Klávesy fungují hned, bez předchozího kliknutí na snímek.

## Pruh nástrojů

Klikněte na libovolný prvek v náhledu a nad ním se objeví pruh nástrojů:

![Plovoucí pruh nástrojů nad vybraným prvkem](img/html-toolbar.png)

- **Soubor a historie**: Uložit, Uložit jako…, Zpět, Znovu, Najít; přepínač **Automatické ukládání** zapisuje změny v pravidelných intervalech.
- Přepínač **Náhled / Zdroj**; **Prezentovat** zobrazí stránku na celou obrazovku.
- **Formátování**: tučné, kurzíva, zvětšení a zmenšení velikosti písma; **panel stylů** pro vybraný prvek (barvy a další).
- **Vložit**: nadpis, odstavec, tabulka, obrázek (podle odkazu), další.
- **Operace s obrázkem** (s vybraným obrázkem): oříznout, **odebrat pozadí**, nahradit, zamknout poměr stran.
- **Operace s prvkem** (s vybraným prvkem v inspektoru náhledu): odstranit, duplikovat, posunout nahoru a dolů.
- **Tlačítko AI**: otevře panel AI; můžete se rovnou zeptat na vybraný prvek.

## Export

Nabídka Soubor, všechno místní a všechno se ptá, kam výsledek uložit:

- **Exportovat jako Word…** a **Exportovat jako PDF…** zapíšou skutečný .docx nebo .pdf.
- **Exportovat jako ODT…** zapíše .odt (text OpenDocument) stejným převodem jako export do Wordu; pokud se při něm něco změní nebo vypadne, uvidíte seznam a nejdřív to potvrdíte.
- **Exportovat jako samostatné HTML…** zapíše jeden .html s vloženými obrázky. Nepřepíše soubor, který máte právě otevřený, a řekne vám, kolik obrázků se mu nepodařilo vložit.

## Vložit kostru

Pro prázdnou stránku **Vložit ▸ Vložit kostru** zapíše minimální dokument ve standardním režimu:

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

Každá část tam je z nějakého důvodu, a proto je to příkaz, a ne něco, co se píše:

- **doctype**, jinak náhled běží v režimu quirks, kde se řízení velikosti rámečků a rozvržení tabulek řídí jinými pravidly, než čekáte;
- **`lang`**, jinak čtečka obrazovky nemá jazyk, ve kterém by stránku četla, a prohlížeč vybere písmo a kontrolu pravopisu pro nesprávný jazyk;
- **`charset`**, jinak se stránka s nelatinkovým textem může vykódovat jako mojibake.

Meta viewport je záměrně vynecháno: tento dokument se vykresluje v panelu na ploše bez mobilního viewportu, kterého by se to týkalo.

`lang` sleduje jazyk uživatelského rozhraní aplikace, takže kostru, kterou vložíte, je ta, na kterou jsou vaše nástroje již nastaveny. Potom ji můžete libovolně upravovat.

Položka se zobrazuje pouze v režimu úprav a pouze dokud je dokument prázdný — jakmile je tu obsah, není kam kostru _vložit_.

## Upravit rovnici

Zadávejte vizuálně nebo upravujte LaTeX. HTML uchová zdroj pro pozdější úpravy.

Na panelu zvolte Vložit rovnici, použijte vizuální pole, šablony nebo LaTeX a potvrďte. Uloženou rovnici upravíte kliknutím v náhledu. Pro vložení do textu vyberte odstavec a vypněte samostatný řádek; rovnice se přidá na konec odstavce.

Výraz, který sazba nezvládne, se neztratí: rovnice si ponechá zdroj LaTeX a v dokumentu zobrazí surový text, takže ji lze znovu otevřít a opravit.
