import type { zh } from './zh'

export const cs = {
  homeFolderListLabel: 'Připojené složky',
  homeFolderEmptyTitle: 'Zatím nejsou připojené žádné složky',
  homeFolderEmptyBody:
    'Připojte složku, kterou často používáte, a její dokumenty a obrázky se zobrazí přímo tady.',
  homeFolderLink: 'Přidat složku',
  homeFolderRelink: 'Připojit znovu',
  homeFolderRelinkNamed: 'Znovu připojit {name}',
  homeFolderOk: 'Připojeno',
  homeFolderLostRevoked: 'Oprávnění k této složce bylo ztraceno. Připojte ji znovu.',
  homeFolderLostMissing:
    'Tuto složku nelze najít. Pokud jste ji přesunuli nebo smazali, připojte ji znovu.',
  homeFolderLost: 'Ke složce nelze přistoupit. Připojte ji znovu.',
  homeFolderMenu: 'Nabídka pro {name}',
  homeFolderRemove: 'Odebrat',
  homeFolderRemoveTitle: 'Odebrat složku „{name}“?',
  homeFolderRemoveBody:
    'Odeberou se i záznamy v nedávných a oblíbených pro soubory z této složky (počet: {count}). Samotné soubory zůstanou.',
  homeFolderRemoved: 'Složka odebrána.',
  homeFolderBack: 'O složku výš',
  homeFolderPath: 'Aktuální složka',
  homeFolderSubfolder: 'Složka',
  homeFolderInsideEmpty: 'V této složce nejsou žádné dokumenty ani obrázky k otevření.',
  homeDeviceDocsTitle: 'Dokumenty v tomto zařízení',
  homeDeviceDocsRowMeta: 'Všechny dokumenty z telefonu v jednom seznamu',
  homeDeviceDocsAskBody:
    'Automaticky najde v tomto telefonu dokumenty HWP, Word, Excel, PDF a další a shromáždí je zde.',
  homeDeviceDocsAskPrivacy:
    'Dokument se čte jen tehdy, když ho otevřete, a nic se nikam neodesílá. Bez tohoto povolení vše funguje jako dosud.',
  homeDeviceDocsAllow: 'Povolit',
  homeDeviceDocsAllowHint:
    'Na stránce nastavení, která se otevře, zapněte pro tuto aplikaci přístup ke všem souborům a vraťte se.',
  homeDeviceDocsNotGranted: 'Zatím nepovoleno. Klepněte znovu, až to budete potřebovat.',
  homeDeviceDocsBack: 'Zpět na složky',
  homeDeviceDocsLoading: 'Hledání dokumentů',
  homeDeviceDocsFailed: 'Seznam dokumentů se nepodařilo získat.',
  homeDeviceDocsRetry: 'Hledat znovu',
  homeDeviceDocsEmpty: 'V tomto zařízení nebyly nalezeny žádné dokumenty, které lze otevřít.',
  homeDeviceDocsSearch: 'Hledat podle názvu dokumentu',
  homeDeviceDocsKinds: 'Typ dokumentu',
  homeDeviceDocsKindAll: 'Vše',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Ostatní',
  homeDeviceDocsCount: 'Dokumenty: {count}',
  homeDeviceDocsNoMatch: 'Žádné dokumenty neodpovídají.',
  homeDeviceDocsMore: 'Zobrazit dalších {count}',
  homeDeviceDocsOpenFailed:
    'Dokument se nepodařilo otevřít. Možná byl smazán, nebo je přístup ke všem souborům vypnutý.',
} as const satisfies Record<keyof typeof zh, string>
