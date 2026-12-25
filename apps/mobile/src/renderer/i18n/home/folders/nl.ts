import type { zh } from './zh'

export const nl = {
  homeFolderListLabel: 'Gekoppelde mappen',
  homeFolderEmptyTitle: 'Nog geen mappen gekoppeld',
  homeFolderEmptyBody:
    'Koppel een map die je vaak gebruikt, dan staan de documenten en afbeeldingen daaruit meteen hier.',
  homeFolderLink: 'Map toevoegen',
  homeFolderRelink: 'Opnieuw koppelen',
  homeFolderRelinkNamed: '{name} opnieuw koppelen',
  homeFolderOk: 'Gekoppeld',
  homeFolderLostRevoked: 'De toestemming voor deze map is verlopen. Koppel hem opnieuw.',
  homeFolderLostMissing:
    'Deze map is niet gevonden. Heb je hem verplaatst of verwijderd, koppel hem dan opnieuw.',
  homeFolderLost: 'De map is niet bereikbaar. Koppel de map opnieuw.',
  homeFolderMenu: 'Menu voor {name}',
  homeFolderRemove: 'Verwijderen',
  homeFolderRemoveTitle: 'Map ‘{name}’ verwijderen?',
  homeFolderRemoveBody:
    'De {count} items bij recent en favorieten voor bestanden in deze map worden ook verwijderd. De bestanden zelf blijven staan.',
  homeFolderRemoved: 'Map verwijderd.',
  homeFolderBack: 'Map hoger',
  homeFolderPath: 'Huidige map',
  homeFolderSubfolder: 'Map',
  homeFolderInsideEmpty: 'Deze map bevat geen documenten of afbeeldingen om te openen.',
  homeDeviceDocsTitle: 'Documenten op dit apparaat',
  homeDeviceDocsRowMeta: 'Alle documenten op je telefoon in één lijst',
  homeDeviceDocsAskBody:
    'Vindt automatisch HWP-, Word-, Excel-, PDF- en andere documenten op deze telefoon en verzamelt ze hier.',
  homeDeviceDocsAskPrivacy:
    'Een document wordt alleen gelezen als je het opent, en er wordt niets verstuurd. Zonder toestemming werkt alles zoals nu.',
  homeDeviceDocsAllow: 'Toestaan',
  homeDeviceDocsAllowHint:
    'Zet op de instellingenpagina die opent toegang tot alle bestanden aan voor deze app en kom dan terug.',
  homeDeviceDocsNotGranted: 'Nog niet toegestaan. Tik opnieuw wanneer je het nodig hebt.',
  homeDeviceDocsBack: 'Terug naar mappen',
  homeDeviceDocsLoading: 'Documenten zoeken',
  homeDeviceDocsFailed: 'De lijst met documenten kon niet worden opgehaald.',
  homeDeviceDocsRetry: 'Opnieuw zoeken',
  homeDeviceDocsEmpty:
    'Er zijn op dit apparaat geen documenten gevonden die kunnen worden geopend.',
  homeDeviceDocsSearch: 'Zoeken op documentnaam',
  homeDeviceDocsKinds: 'Documenttype',
  homeDeviceDocsKindAll: 'Alles',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Overig',
  homeDeviceDocsCount: '{count} documenten',
  homeDeviceDocsNoMatch: 'Geen documenten gevonden die overeenkomen.',
  homeDeviceDocsMore: 'Nog {count} tonen',
  homeDeviceDocsOpenFailed:
    'Het document kon niet worden geopend. Het is misschien verwijderd, of toegang tot alle bestanden staat uit.',
} as const satisfies Record<keyof typeof zh, string>
