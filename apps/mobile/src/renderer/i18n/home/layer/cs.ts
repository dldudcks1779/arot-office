import type { zh } from './zh'

export const cs = {
  homeRunSaveAsReceived: 'Tento soubor byl přijat. Při uložení se vytvoří nový soubor.',
  homeRunEditorOffTitle: 'Editor {name} je vypnutý',
  homeRunEditorOffBody:
    'Zapněte ho, abyste mohli tento soubor otevřít. Znovu ho vypnete v nastavení.',
  homeRunEditorOffConfirm: 'Zapnout a otevřít',
  homeRunReceiveTitle: 'Přijaté soubory',
  homeRunReceiveCount: 'Souborů: {count}',
  homeRunReceiveClose: 'Zavřít přijaté soubory',
  homeRunReceiveOpen: 'Otevřít',
  homeRunReceivePdfOff: 'Nástroje PDF jsou vypnuté',
  homeRunReceivePdfOn: 'Zapnout a pokračovat',
  homeRunNext: 'Další',
  homeRunSkip: 'Přeskočit',
  homeHelpAccessTitle: 'Oprávnění a přístup',
  homeAccessFiles: 'Soubory',
  homeAccessFilesBody:
    'Aplikace otevírá pouze soubory, které vyberete, sdílíte s ní nebo otevřete z připojené složky.',
  homeAccessFolders: 'Složky',
  homeAccessFoldersBody: 'Karta Složky zobrazuje pouze složky, které připojíte.',
  homeAccessCamera: 'Fotoaparát',
  homeAccessCameraAndroid:
    'Při skenování pomocí [Dokument] používá skener od Googlu fotoaparát na vlastní obrazovce. Při prvním použití [Kniha] požádá GenOffice o oprávnění k fotoaparátu. Pořízené snímky neopouštějí vaše zařízení.',
  homeAccessCameraIos:
    'Fotoaparát se používá při skenování dokumentů. Při prvním skenování vás iOS může požádat o povolení přístupu k fotoaparátu. Pořízené snímky neopouštějí vaše zařízení.',
  homeAccessCameraBody: 'Fotoaparát se používá při skenování dokumentů.',
  homeAccessInternetBody:
    'Aplikace se připojuje k internetu, když používáte AI nebo otevřete HTML s online obsahem. Také se ptá obchodu s aplikacemi na novou verzi; to lze vypnout v nastavení.',
  homeAccessInternetAndroid:
    'V Androidu může Google stáhnout součásti pro skenování a rozpoznávání textu a dostává údaje o používání a diagnostice. Naskenovaný obsah zůstává v zařízení.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Úvodní průvodce',
  homeRunStart: 'Začít',
  homeRunTipEditButton: 'Chcete-li provést změny, klepněte na [Upravit]',
  homeRunTipFlowView: 'Pro čtení přizpůsobené obrazovce klepněte na [{view}]',
  homeRunTipFirstEdit:
    'Kopie pro obnovení se vytváří automaticky. Originál se uloží, když klepnete na [Hotovo]',
  homeRunTipFirstKeyboard: 'Formát textu změníte tlačítkem [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Otevírejte a upravujte dokumenty HWP, Word, Excel, PowerPoint, PDF, Markdown a další v jedné aplikaci.',
  homeRunDocsTitle: 'Jaké dokumenty otevře',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Čtěte a upravujte je přímo v telefonu.',
  homeRunDocsPdfTitle: 'PDF: zobrazení, úpravy, skenování',
  homeRunDocsPdfBody: 'Přidávejte poznámky a podpisy nebo naskenujte papír do PDF.',
  homeRunDocsMoreTitle: 'Markdown, myšlenkové mapy a další',
  homeRunDocsMoreBody: 'Otevře i text, HTML a e-knihy (EPUB).',
  homeRunEditTitle: 'Upravujte a ukládejte',
  homeRunEditTextTitle: 'Text a formát',
  homeRunEditTextBody:
    'Klepnutím na [Upravit] začnete upravovat, tlačítkem [Aa] změníte formát textu.',
  homeRunEditTableTitle: 'Tabulky',
  homeRunEditTableBody: 'Vkládejte a mažte řádky a sloupce, slučujte a rozdělujte buňky.',
  homeRunEditSaveTitle: 'Ukládání',
  homeRunEditSaveBody:
    'Klepnutím na [Hotovo] uložíte původní soubor. Během úprav se uchovává kopie pro obnovení.',
  homeRunFreeTitle: 'Zdarma',
  homeRunFreeAccount: 'Bez účtu',
  homeRunFreeAds: 'Bez reklam',
  homeRunFreePayment: 'Bez plateb',
  homeRunFreeBody:
    'V aplikaci není nic ke koupi. AI je zpočátku vypnutá; když ji zapnete, běží na vašem vlastním předplatném nebo klíči.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Všechny dokumenty v zařízení',
  homeAccessDeviceBody:
    'Když to povolíte, aplikace sama najde dokumenty v telefonu a zobrazí je na kartě Složky v části „{section}“. Soubory se čtou, až když je otevřete, a seznam zůstává v telefonu.',
  homeAccessDeviceNote:
    '[Povolit] otevře stránku nastavení Androidu. Aplikaci můžete používat i bez toho.',
  homeAccessDeviceAllow: 'Povolit',
  homeAccessDeviceGranted: 'Povoleno',
  homeAccessFilesBodyDevice:
    'Aplikace otevírá soubory, které vyberete, sdílíte do ní nebo máte v připojené složce. S přístupem ke všem dokumentům najde i dokumenty v telefonu.',
  homeAccessFoldersBodyDevice:
    'Karta Složky zobrazuje připojené složky, a pokud to povolíte, i „{section}“.',
  homeRunPermTitle: 'Dovolte aplikaci najít vaše dokumenty',
  homeRunPermSub: 'Aplikaci můžete používat i bez toho.',
  homeRunPermOptional: 'Volitelné',
  homeRunPermDeviceBody:
    'Shromáždí HWP, Word, Excel a PDF z telefonu v „{section}“ na kartě Složky. Nic neopustí telefon.',
  homeRunPermFolderBody: 'Mějte často používanou složku na kartě Složky.',
  homeRunPermMore:
    'Kdy se používá fotoaparát a internet, zjistíte v {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
