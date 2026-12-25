import type { zh } from './zh'

export const de = {
  sectionDesc:
    'Ausgeschaltete Editoren verschwinden aus den Listen für neue Dokumente; beim Öffnen einer ihrer Dateien wird gefragt, ob der Editor eingeschaltet werden soll. Bereits geöffnete Dokumente bleiben offen.',
  aiOffKeeps:
    'Beim Ausschalten der KI bleiben Anmeldungen, Schlüssel, Skills und Einstellungen erhalten; nach dem Einschalten ist alles wieder da. Terminalbefehle und MCP funktionieren weiterhin.',
  aiOffAsk: 'Laufende KI-Aufgaben: {count}. Anhalten und KI ausschalten?',
  aiOffStop: 'Anhalten und ausschalten',
  aiOffCancel: 'Abbrechen',
  saveFailed: 'Konnte nicht geändert werden. Bitte erneut versuchen.',
  videoName: 'Videoeditor',
  videoNone:
    'Videos schneiden, Untertitel hinzufügen und als MP4 speichern. Nur bei Bedarf hinzufügen (Download etwa {size} MB).',
  videoOutdated:
    'Diese Version benötigt einen neuen Download (etwa {size} MB). Ihre Videos bleiben erhalten.',
  videoAdd: 'Hinzufügen',
  videoAddFile: 'Aus Datei hinzufügen…',
  videoUpdate: 'Aktualisieren',
  videoGetting: 'Wird heruntergeladen {percent} %',
  videoUnpacking: 'Wird installiert {percent} %',
  videoReady:
    'Hinzugefügt. Neue Videos erstellen Sie über das + in der Tableiste (belegt {size} MB).',
  videoRemove: 'Löschen',
  videoRemoving: 'Wird gelöscht…',
  videoRemoveAsk: 'Videoeditor löschen? Ihre Videos bleiben erhalten.',
  videoFailedDownload:
    'Der Download ist fehlgeschlagen. Prüfen Sie die Internetverbindung und versuchen Sie es erneut.',
  videoFailedFile: 'Diese Datei passt nicht zu dieser Version.',
  videoFailedDisk: 'Speichern nicht möglich. Prüfen Sie den freien Speicherplatz.',
  videoFailedOpen: 'Schließen Sie zuerst alle geöffneten Video-Tabs und löschen Sie ihn dann.',
  videoFailedRemove:
    'Einige Dateien konnten nicht gelöscht werden. Starten Sie die App neu und versuchen Sie es erneut.',
} satisfies Record<keyof typeof zh, string>
