import type { zh } from './zh'

export const nl = {
  recordingName: 'Opname {when}',
  noteFiles: 'Spraaknotities',
  dlgSaveTitle: 'Spraaknotitie opslaan',
  dlgPickModel: 'Spraakmodelbestand kiezen',
  modelFiles: 'Spraakmodellen',
  dlgOpenSound: 'Audiobestand openen',
  soundFiles: 'Audiobestanden',
  allFiles: 'Alle bestanden',

  dlgMakeTitle: 'Document maken',
  filesHwp: 'HWP-documenten',
  filesWord: 'Word-documenten',
  filesExcel: 'Excel-werkmappen',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Tekst',
  filesSubtitles: 'Ondertitels',
  replaceMsg: '‘{name}’ bestaat al. Vervangen?',
  replaceDetail: 'Wat nu in dat bestand staat, gaat verloren.',
  openNow: 'Dat bestand is nu geopend. Kies een andere naam.',
  failMake:
    'Het maken is mislukt. De notitie is ongewijzigd. Probeer een andere naam of een andere plek.',

  btnSave: 'Opslaan',
  btnDontSave: 'Niet opslaan',
  btnCancel: 'Annuleren',
  btnLater: 'Later',
  btnDiscard: 'Weggooien',
  btnDelete: 'Verwijderen',
  btnReplace: 'Vervangen',
  btnKeepRecording: 'Blijven opnemen',
  btnFinishAndClose: 'Opname beëindigen en sluiten',
  btnSaveAs: 'Onder een andere naam opslaan',
  btnTryAgain: 'Opnieuw proberen',
  btnOk: 'OK',

  closeUnsavedMsg: 'De wijzigingen in ‘{name}’ opslaan?',
  closeUnsavedDetail:
    'Als je niet opslaat, gaan je verbeteringen verloren. De uitgeschreven tekst blijft.',

  recordingMsg: 'Je bent aan het opnemen.',
  recordingTabDetail:
    'Als je blijft opnemen, sluit alleen het tabblad. De knop ‘Opname loopt’ brengt het terug.',
  recordingHideDetail:
    'Als je blijft opnemen, wordt alleen het venster verborgen. Het pictogram naast de klok brengt het terug.',
  recordingMinimizeDetail: 'Als je blijft opnemen, wordt het venster geminimaliseerd.',

  noAnswerMsg:
    'Het opnameprogramma antwoordt niet, dus de opname is nog niet beëindigd. Het geluid tot nu toe staat op deze computer. Probeer het zo opnieuw.',
  endedUnsettledMsg:
    'De opname is beëindigd. Het geluid staat in de lijst met niet-opgeslagen opnamen op deze computer.',

  settleMsg: 'De opname opslaan?',
  settleDetail:
    'Als je Later kiest, blijft de opname in de lijst met niet-opgeslagen opnamen op deze computer.',
  discardMsg: 'Deze opname weggooien?',
  discardDetail: 'Het geluid wordt verwijderd. Dit kan niet ongedaan worden gemaakt.',
  discardAddedDetail:
    'Alleen wat je net hebt opgenomen, wordt verwijderd. De oorspronkelijke notitie blijft. Dit kan niet ongedaan worden gemaakt.',

  deleteMsg: 'Deze opname verwijderen?',
  deleteWithAddedDetail:
    'Alles wat erachteraan is opgenomen, wordt ook verwijderd. Dit kan niet ongedaan worden gemaakt.',
  deleteChangesMsg: 'Ook de verbeteringen gaan verloren.',
  deleteChangesDetail:
    'De notitie waaraan deze opname is toegevoegd, is niet leesbaar, dus de niet-opgeslagen verbeteringen konden er niet in worden teruggezet. Toch verwijderen?',
  deleteRefusedMsg:
    'De opname is open in een tabblad of wordt nog gecontroleerd en is dus niet verwijderd.',

  changedMsg: 'Deze notitie is ergens anders gewijzigd.',
  changedDetail:
    'Om beide versies te bewaren, wordt wat je hier ziet onder een andere naam opgeslagen. Het bestand blijft zoals het is.',
  goneMsg: 'Het bestand van deze notitie is weg.',
  goneDetail:
    'Misschien is het verplaatst of verwijderd. Sla wat je hier ziet op onder een andere naam.',
  notReplacedMsg:
    'Hier kan een bestand niet veilig worden vervangen. Het oorspronkelijke bestand is ongewijzigd. Sla op onder een andere naam of op een andere plek.',
  inUseMsg: 'Een ander programma gebruikt dit bestand, dus het is niet opgeslagen.',
  inUseDetail:
    'Sluit het bestand daar of wacht even en probeer het dan opnieuw. Het oorspronkelijke bestand is ongewijzigd.',
  openElsewhere: 'Dat bestand is open in een ander tabblad. Kies een andere naam.',

  updateHeldMsg: 'GenOffice installeert de update zodra je de opname beëindigt.',

  failNotANote: 'Dit bestand is geen spraaknotitie.',
  failTooLarge: 'Deze spraaknotitie is te groot om te openen.',
  failUnreadable: 'Het bestand kan niet worden gelezen.',
  failGone: 'Deze opname is er niet meer.',
  failNoRecorder:
    'Een onderdeel van GenOffice dat spraaknotities nodig hebben, ontbreekt. Installeer GenOffice opnieuw.',
  failSave: 'De notitie kon niet worden opgeslagen. Je opname staat nog op deze computer.',
  failNoSpace: 'De schijf is vol. Je opname staat nog op deze computer.',
  failDeleteSound: 'Het geluid kon niet worden verwijderd.',

  trayRecording: 'Opname loopt',
  trayPaused: 'Opname gepauzeerd',
  trayOpen: 'Opname tonen',
} satisfies Record<keyof typeof zh, string>
