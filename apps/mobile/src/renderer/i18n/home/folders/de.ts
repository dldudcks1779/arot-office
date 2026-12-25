import type { zh } from './zh'

export const de = {
  homeFolderListLabel: 'Verknüpfte Ordner',
  homeFolderEmptyTitle: 'Noch keine Ordner verknüpft',
  homeFolderEmptyBody:
    'Verknüpfen Sie einen häufig genutzten Ordner, dann erscheinen seine Dokumente und Bilder direkt hier.',
  homeFolderLink: 'Ordner hinzufügen',
  homeFolderRelink: 'Neu verknüpfen',
  homeFolderRelinkNamed: '{name} neu verknüpfen',
  homeFolderOk: 'Verknüpft',
  homeFolderLostRevoked:
    'Die Berechtigung für diesen Ordner ist verloren gegangen. Verknüpfen Sie ihn neu.',
  homeFolderLostMissing:
    'Dieser Ordner wurde nicht gefunden. Wenn Sie ihn verschoben oder gelöscht haben, verknüpfen Sie ihn neu.',
  homeFolderLost: 'Der Ordner ist nicht erreichbar. Verknüpfen Sie ihn neu.',
  homeFolderMenu: 'Menü für {name}',
  homeFolderRemove: 'Entfernen',
  homeFolderRemoveTitle: 'Ordner „{name}“ entfernen?',
  homeFolderRemoveBody:
    'Die {count} Einträge unter Zuletzt und Favoriten für Dateien in diesem Ordner werden ebenfalls entfernt. Die Dateien selbst bleiben erhalten.',
  homeFolderRemoved: 'Ordner entfernt.',
  homeFolderBack: 'Übergeordneter Ordner',
  homeFolderPath: 'Aktueller Ordner',
  homeFolderSubfolder: 'Ordner',
  homeFolderInsideEmpty: 'In diesem Ordner gibt es keine Dokumente oder Bilder zum Öffnen.',
  homeDeviceDocsTitle: 'Dokumente auf diesem Gerät',
  homeDeviceDocsRowMeta: 'Alle Dokumente auf dem Handy in einer Liste',
  homeDeviceDocsAskBody:
    'Findet HWP-, Word-, Excel-, PDF- und andere Dokumente auf diesem Handy automatisch und zeigt sie hier gesammelt an.',
  homeDeviceDocsAskPrivacy:
    'Ein Dokument wird nur gelesen, wenn Sie es öffnen, und nichts wird irgendwohin gesendet. Ohne Erlaubnis funktioniert alles wie bisher.',
  homeDeviceDocsAllow: 'Erlauben',
  homeDeviceDocsAllowHint:
    'Schalten Sie auf der Einstellungsseite, die sich öffnet, den Zugriff auf alle Dateien für diese App ein und kehren Sie dann zurück.',
  homeDeviceDocsNotGranted: 'Noch nicht erlaubt. Tippen Sie erneut, wenn Sie es brauchen.',
  homeDeviceDocsBack: 'Zurück zu den Ordnern',
  homeDeviceDocsLoading: 'Dokumente werden gesucht',
  homeDeviceDocsFailed: 'Die Dokumentliste konnte nicht abgerufen werden.',
  homeDeviceDocsRetry: 'Erneut suchen',
  homeDeviceDocsEmpty: 'Auf diesem Gerät wurden keine Dokumente gefunden, die sich öffnen lassen.',
  homeDeviceDocsSearch: 'Nach Dokumentname suchen',
  homeDeviceDocsKinds: 'Dokumenttyp',
  homeDeviceDocsKindAll: 'Alle',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Sonstige',
  homeDeviceDocsCount: '{count} Dokumente',
  homeDeviceDocsNoMatch: 'Keine passenden Dokumente.',
  homeDeviceDocsMore: '{count} weitere anzeigen',
  homeDeviceDocsOpenFailed:
    'Das Dokument konnte nicht geöffnet werden. Es wurde vielleicht gelöscht, oder der Zugriff auf alle Dateien ist aus.',
} as const satisfies Record<keyof typeof zh, string>
