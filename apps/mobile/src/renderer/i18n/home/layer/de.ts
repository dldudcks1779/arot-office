import type { zh } from './zh'

export const de = {
  homeRunSaveAsReceived:
    'Diese Datei wurde empfangen. Beim Speichern wird eine neue Datei erstellt.',
  homeRunEditorOffTitle: 'Der Editor „{name}“ ist ausgeschaltet',
  homeRunEditorOffBody:
    'Schalten Sie ihn ein, um diese Datei zu öffnen. In den Einstellungen können Sie ihn wieder ausschalten.',
  homeRunEditorOffConfirm: 'Einschalten und öffnen',
  homeRunReceiveTitle: 'Empfangene Dateien',
  homeRunReceiveCount: '{count} Dateien',
  homeRunReceiveClose: 'Empfangene Dateien schließen',
  homeRunReceiveOpen: 'Öffnen',
  homeRunReceivePdfOff: 'Die PDF-Werkzeuge sind ausgeschaltet',
  homeRunReceivePdfOn: 'Einschalten und weiter',
  homeRunNext: 'Weiter',
  homeRunSkip: 'Überspringen',
  homeHelpAccessTitle: 'Berechtigungen und Zugriff',
  homeAccessFiles: 'Dateien',
  homeAccessFilesBody:
    'Die App öffnet nur Dateien, die du auswählst, mit ihr teilst oder in einem verknüpften Ordner aufrufst.',
  homeAccessFolders: 'Ordner',
  homeAccessFoldersBody: 'Unter „Ordner“ erscheinen nur Ordner, die du verknüpfst.',
  homeAccessCamera: 'Kamera',
  homeAccessCameraAndroid:
    'Beim Scannen mit [Dokument] verwendet der Google-Scanner die Kamera in seiner eigenen Ansicht. Wenn du [Buch] zum ersten Mal nutzt, fragt GenOffice nach der Kameraberechtigung. Aufgenommene Fotos verlassen dein Gerät nicht.',
  homeAccessCameraIos:
    'Beim Scannen von Dokumenten wird die Kamera verwendet. Beim ersten Scan kann iOS nach deiner Erlaubnis für die Kamera fragen. Aufgenommene Fotos verlassen dein Gerät nicht.',
  homeAccessCameraBody: 'Beim Scannen eines Dokuments wird die Kamera verwendet.',
  homeAccessInternetBody:
    'Die App verbindet sich, wenn du KI nutzt oder HTML mit Onlineinhalten öffnest. Außerdem fragt sie den App-Store nach einer neuen Version; das kannst du in den Einstellungen ausschalten.',
  homeAccessInternetAndroid:
    'Unter Android kann Google Komponenten zum Scannen und zur Texterkennung herunterladen und erhält Nutzungs- und Diagnosedaten. Gescannte Inhalte bleiben auf deinem Gerät.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Einführung',
  homeRunStart: 'Los geht’s',
  homeRunTipEditButton: 'Zum Ändern auf [Bearbeiten] tippen',
  homeRunTipFlowView: 'Zum Lesen in Bildschirmbreite auf [{view}] tippen',
  homeRunTipFirstEdit:
    'Eine Wiederherstellungskopie wird automatisch angelegt. Das Original wird gespeichert, wenn Sie auf [Fertig] tippen',
  homeRunTipFirstKeyboard: 'Mit [Aa] ändern Sie das Textformat',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'HWP, Word, Excel, PowerPoint, PDF, Markdown und mehr in einer App öffnen und bearbeiten.',
  homeRunDocsTitle: 'Diese Dokumente öffnen',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Direkt auf dem Handy lesen und bearbeiten.',
  homeRunDocsPdfTitle: 'PDF ansehen, bearbeiten, scannen',
  homeRunDocsPdfBody: 'Notizen und Unterschriften einfügen oder Papier als PDF scannen.',
  homeRunDocsMoreTitle: 'Markdown, Mindmaps und mehr',
  homeRunDocsMoreBody: 'Auch Text, HTML und E-Books (EPUB) lassen sich öffnen.',
  homeRunEditTitle: 'Bearbeiten und speichern',
  homeRunEditTextTitle: 'Text und Format',
  homeRunEditTextBody: 'Mit [Bearbeiten] ändern Sie den Text, mit [Aa] das Textformat.',
  homeRunEditTableTitle: 'Tabellen',
  homeRunEditTableBody: 'Zeilen und Spalten einfügen oder löschen, Zellen verbinden oder teilen.',
  homeRunEditSaveTitle: 'Speichern',
  homeRunEditSaveBody:
    'Mit [Fertig] wird in die Originaldatei gespeichert. Während Sie bearbeiten, bleibt eine Wiederherstellungskopie erhalten.',
  homeRunFreeTitle: 'Kostenlos',
  homeRunFreeAccount: 'Kein Konto',
  homeRunFreeAds: 'Keine Werbung',
  homeRunFreePayment: 'Keine Zahlung',
  homeRunFreeBody:
    'In der App gibt es nichts zu kaufen. KI ist anfangs aus; wenn Sie sie einschalten, läuft sie über Ihr eigenes Abo oder Ihren Schlüssel.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Alle Dokumente auf dem Gerät',
  homeAccessDeviceBody:
    'Wenn Sie es erlauben, findet die App Dokumente auf Ihrem Handy und zeigt sie im Tab „Ordner“ unter „{section}“. Dateien werden erst beim Öffnen gelesen, und die Liste bleibt auf Ihrem Handy.',
  homeAccessDeviceNote:
    '[Erlauben] öffnet eine Seite der Android-Einstellungen. Die App funktioniert auch ohne.',
  homeAccessDeviceAllow: 'Erlauben',
  homeAccessDeviceGranted: 'Erlaubt',
  homeAccessFilesBodyDevice:
    'Die App öffnet Dateien, die Sie auswählen, mit ihr teilen oder in einem verknüpften Ordner haben. Mit Zugriff auf alle Dokumente findet sie auch Dokumente auf Ihrem Handy.',
  homeAccessFoldersBodyDevice:
    'Unter „Ordner“ erscheinen verknüpfte Ordner und, wenn Sie es erlauben, „{section}“.',
  homeRunPermTitle: 'Dokumente finden lassen',
  homeRunPermSub: 'Die App funktioniert auch ohne diese Erlaubnis.',
  homeRunPermOptional: 'Optional',
  homeRunPermDeviceBody:
    'Sammelt HWP-, Word-, Excel- und PDF-Dateien des Handys unter „{section}“ im Tab „Ordner“. Nichts verlässt das Handy.',
  homeRunPermFolderBody: 'Einen häufig genutzten Ordner im Tab „Ordner“ griffbereit haben.',
  homeRunPermMore:
    'Wann Kamera und Internet genutzt werden, sehen Sie unter {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
