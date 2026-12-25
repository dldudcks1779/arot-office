import type { zh } from './zh'

export const nl = {
  appName: 'Video',
  untitled: 'Nieuwe video',
  loading: 'Video-editor wordt geopend…',
  failEditor: 'De video-editor kon niet worden gestart.',
  btnRetry: 'Opnieuw proberen',
  menuOpenProject: 'Videoproject openen…',
  menuUpdate: 'Video-editor bijwerken…',
  menuExport: 'Exporteren naar MP4…',
  exportFailed: 'Exporteren mislukt: {error}',
  exporting: 'Exporteren… {percent}%',
  exportDone: 'Opgeslagen als {name}.',
  exportShow: 'Tonen in map',
  btnCancel: 'Annuleren',
  btnClose: 'Sluiten',
  speechAskTitle: 'Ondertitels maken van de spraak?',
  speechAsk:
    'Een spraakmodel ({size} MB) moet één keer worden gedownload. Het geluid wordt alleen op deze computer verwerkt en nergens naartoe gestuurd.',
  speechGet: 'Downloaden',
  speechGetting: 'Spraakmodel downloaden… {percent}%',
  speechHearing: 'Spraak uitschrijven… {percent}%',
  speechNoModel: 'Om ondertitels van spraak te maken moet het spraakmodel worden gedownload.',
  speechGetFailed:
    'Het spraakmodel kon niet worden gedownload. Controleer de internetverbinding en probeer het opnieuw.',
  speechFailed: 'De spraak kon niet worden uitgeschreven. Probeer het opnieuw.',
  speechStopped: 'Uitschrijven gestopt.',
  speechRemove: 'Spraakmodel verwijderen…',
  speechRemoveAsk:
    'Het spraakmodel ({size} MB) verwijderen? Ondertitels die al zijn gemaakt, blijven staan. Het wordt opnieuw gedownload als u weer ondertitels van spraak maakt.',
  speechRemoveYes: 'Verwijderen',
  speechNone: 'Er is geen spraakmodel gedownload.',
  musicDip: 'Muziek zachter bij spraak',
  musicNone: 'Deze video heeft geen muziek die de app aanpast.',
  musicNoSpeech:
    'Geen enkele clip bevat spraak, dus er is geen plek om de muziek zachter te zetten.',
  musicDipFailed: 'De muziek kon bij spraak niet zachter worden gezet. {reason}',
  musicStepChanged:
    'De video is sindsdien gewijzigd, dus deze stap kan niet ongedaan worden gemaakt of opnieuw worden uitgevoerd.',
} satisfies Record<keyof typeof zh, string>
