import type { zh } from './zh'

export const de = {
  recordingName: 'Aufnahme {when}',
  noteFiles: 'Sprachnotizen',
  dlgSaveTitle: 'Sprachnotiz speichern',
  dlgPickModel: 'Sprachmodelldatei auswählen',
  modelFiles: 'Sprachmodelle',
  dlgOpenSound: 'Audiodatei öffnen',
  soundFiles: 'Audiodateien',
  allFiles: 'Alle Dateien',

  dlgMakeTitle: 'Dokument erstellen',
  filesHwp: 'HWP-Dokumente',
  filesWord: 'Word-Dokumente',
  filesExcel: 'Excel-Arbeitsmappen',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Text',
  filesSubtitles: 'Untertitel',
  replaceMsg: '„{name}“ ist bereits vorhanden. Ersetzen?',
  replaceDetail: 'Der jetzige Inhalt dieser Datei geht verloren.',
  openNow: 'Diese Datei ist gerade geöffnet. Wähle einen anderen Namen.',
  failMake:
    'Das Erstellen ist fehlgeschlagen. Die Notiz ist unverändert. Versuche es mit einem anderen Namen oder Ort.',

  btnSave: 'Speichern',
  btnDontSave: 'Nicht speichern',
  btnCancel: 'Abbrechen',
  btnLater: 'Später',
  btnDiscard: 'Verwerfen',
  btnDelete: 'Löschen',
  btnReplace: 'Ersetzen',
  btnKeepRecording: 'Weiter aufnehmen',
  btnFinishAndClose: 'Aufnahme beenden und schließen',
  btnSaveAs: 'Unter anderem Namen speichern',
  btnTryAgain: 'Erneut versuchen',
  btnOk: 'OK',

  closeUnsavedMsg: 'Änderungen an „{name}“ speichern?',
  closeUnsavedDetail:
    'Ohne Speichern gehen deine Korrekturen verloren. Der transkribierte Text bleibt.',

  recordingMsg: 'Es läuft eine Aufnahme.',
  recordingTabDetail:
    'Wenn du weiter aufnimmst, wird nur der Tab geschlossen. Die Schaltfläche „Aufnahme läuft“ bringt ihn zurück.',
  recordingHideDetail:
    'Wenn du weiter aufnimmst, wird nur das Fenster ausgeblendet. Das Symbol neben der Uhr bringt es zurück.',
  recordingMinimizeDetail: 'Wenn du weiter aufnimmst, wird das Fenster minimiert.',

  noAnswerMsg:
    'Das Aufnahmeprogramm antwortet nicht, deshalb ist die Aufnahme noch nicht beendet. Der bisherige Ton ist auf diesem Computer. Versuche es gleich noch einmal.',
  endedUnsettledMsg:
    'Die Aufnahme ist beendet. Der Ton ist in der Liste der nicht gespeicherten Aufnahmen auf diesem Computer.',

  settleMsg: 'Aufnahme speichern?',
  settleDetail:
    'Mit „Später“ bleibt sie in der Liste der nicht gespeicherten Aufnahmen auf diesem Computer.',
  discardMsg: 'Diese Aufnahme verwerfen?',
  discardDetail: 'Der Ton wird gelöscht. Das lässt sich nicht rückgängig machen.',
  discardAddedDetail:
    'Nur das gerade Aufgenommene wird gelöscht. Die ursprüngliche Notiz bleibt. Das lässt sich nicht rückgängig machen.',

  deleteMsg: 'Diese Aufnahme löschen?',
  deleteWithAddedDetail:
    'Alles, was daran angehängt wurde, wird ebenfalls gelöscht. Das lässt sich nicht rückgängig machen.',
  deleteChangesMsg: 'Auch Korrekturen gehen verloren.',
  deleteChangesDetail:
    'Die Notiz, an die diese Aufnahme angehängt wurde, ist nicht lesbar. Nicht gespeicherte Korrekturen konnten deshalb nicht dorthin zurückgelegt werden. Trotzdem löschen?',
  deleteRefusedMsg:
    'Sie ist in einem Tab geöffnet oder wird noch geprüft und wurde deshalb nicht gelöscht.',

  changedMsg: 'Diese Notiz wurde an anderer Stelle geändert.',
  changedDetail:
    'Damit beide Fassungen erhalten bleiben, wird das hier Gezeigte unter einem anderen Namen gespeichert. Die Datei bleibt, wie sie ist.',
  goneMsg: 'Die Datei dieser Notiz ist verschwunden.',
  goneDetail:
    'Sie wurde vielleicht verschoben oder gelöscht. Speichere das hier Gezeigte unter einem anderen Namen.',
  notReplacedMsg:
    'Hier kann eine Datei nicht sicher ersetzt werden. Die ursprüngliche Datei ist unverändert. Speichere unter einem anderen Namen oder an einem anderen Ort.',
  inUseMsg: 'Ein anderes Programm verwendet diese Datei, deshalb wurde nicht gespeichert.',
  inUseDetail:
    'Schließe die Datei dort oder warte kurz und versuche es dann erneut. Die ursprüngliche Datei ist unverändert.',
  openElsewhere: 'Diese Datei ist in einem anderen Tab geöffnet. Wähle einen anderen Namen.',

  updateHeldMsg: 'GenOffice installiert das Update, wenn du die Aufnahme beendest.',

  failNotANote: 'Diese Datei ist keine Sprachnotiz.',
  failTooLarge: 'Diese Sprachnotiz ist zu groß zum Öffnen.',
  failUnreadable: 'Die Datei kann nicht gelesen werden.',
  failGone: 'Diese Aufnahme gibt es nicht mehr.',
  failNoRecorder:
    'Ein Teil von GenOffice, den Sprachnotizen brauchen, fehlt. Installiere GenOffice neu.',
  failSave:
    'Die Notiz konnte nicht gespeichert werden. Deine Aufnahme ist noch auf diesem Computer.',
  failNoSpace: 'Der Datenträger ist voll. Deine Aufnahme ist noch auf diesem Computer.',
  failDeleteSound: 'Der Ton konnte nicht gelöscht werden.',

  trayRecording: 'Aufnahme läuft',
  trayPaused: 'Aufnahme pausiert',
  trayOpen: 'Aufnahme anzeigen',
} satisfies Record<keyof typeof zh, string>
