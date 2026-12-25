import type { zh } from './zh'

export const de = {
  aiAssistant: 'KI-Assistent',
  cardChecking: 'Wird geprüft…',
  cardNotInstalled: 'Nicht installiert',
  cardSignedOut: 'Nicht angemeldet',
  cardSigningIn: 'Anmeldung läuft…',
  cardReady: 'Verbunden',
  cardReadyPlan: 'Verbunden · {plan}',
  cardMetered: 'Angemeldet, aber nicht mit einem Abonnement',
  cardMeteredAccepted: 'In Verwendung · Abrechnung nach Verbrauch',
  cardError: 'Die Verbindung konnte nicht geprüft werden',
  cardErrNeedsUpdate:
    'Das Programm {provider} auf diesem PC ist zu alt. Aktualisieren Sie es und prüfen Sie dann erneut.',
  cardErrNeedsUpdateVersion:
    'Das Programm {provider} auf diesem PC ({version}) ist zu alt; benötigt wird {minimum} oder neuer. Führen Sie im Terminal {command} aus und prüfen Sie dann erneut.',
  cardErrNeedsUpdatePath: 'Von dieser App ausgeführte Datei:',
  cardErrNeedsUpdateWindows:
    'Wenn Sie {provider} in WSL (Ubuntu) oder in einem anderen Ordner aktualisieren, ändert sich diese Datei nicht. Führen Sie {command} in Windows PowerShell aus.',
  claudeDesktopNote:
    'Die Claude-Desktop-App ist nicht Claude Code, das diese App ausführt. Claude Code ist ein eigenes Programm für das Terminal, daher ändert die Installation oder Aktualisierung der Desktop-App nichts daran.',
  cardErrTimeout:
    'Das Programm {provider} hat nicht rechtzeitig geantwortet. Prüfen Sie es gleich noch einmal.',
  cardErrFailed:
    'Bei der Prüfung von {provider} ist ein Problem aufgetreten. Prüfen Sie es erneut.',
  actionInstall: 'Installieren',
  actionLogin: 'Anmelden',
  actionLoginWindow: 'Browser nicht geöffnet?',
  actionLoginWithCode: 'Zeigt der Browser einen Code?',
  actionLoginBrowser: 'Stattdessen im Browser anmelden',
  actionRecheck: 'Erneut prüfen',
  actionAcceptMetered: 'Trotzdem verwenden',
  actionInstallHelp: 'Offizielle Installationsanleitung',
  actionOpenSettings: 'Einstellungen öffnen',
  actionDismiss: 'Schließen',
  actionSwitchAccount: 'Mit anderem Konto anmelden',
  actionLogout: 'Abmelden',
  installNote:
    'Der offizielle Installationsbefehl von {vendor} wird in einem neuen Terminalfenster ausgeführt.',
  loginNote: 'Die Anmeldeseite, die sich öffnet, stammt von {vendor}.',
  signingInBrowserNote:
    'Melden Sie sich im geöffneten Browser bei Ihrem {vendor}-Konto an und erlauben Sie den Zugriff. Danach wird die Verbindung von selbst hergestellt.',
  signingInWindowNote:
    'Folgen Sie der Anleitung oben im soeben geöffneten Anmeldefenster. Melden Sie sich auf der Anmeldeseite von {vendor} an, die sich im Browser geöffnet hat: Danach schließt sich das Fenster von selbst, und die Verbindung ist hergestellt. Eine zuvor geöffnete Anmeldeseite funktioniert nicht mehr; schließen Sie sie.',
  meteredWarning: 'Das ist kein Abonnement: Abgerechnet wird nach Verbrauch.',
  meteredMeaning:
    'Diese Anmeldung nutzt einen API-Schlüssel oder ein Konto mit nutzungsbasierter Abrechnung, oder ihre Art ließ sich nicht feststellen. Mit „Trotzdem verwenden“ läuft die KI über diese Verbindung, und jede Anfrage wird diesem Konto berechnet.',
  connectTitle: 'KI verbinden, um loszulegen',
  connectBody:
    'Die KI läuft über Ihr bestehendes Claude-, ChatGPT- oder Google-Antigravity-Abonnement. Ein API-Schlüssel ist nicht erforderlich.',
  connectProviderTitle: 'Die Verbindung {provider} ist derzeit nicht nutzbar',
  connectRequestHeld:
    'Ihre Anfrage wird gesendet, sobald die Verbindung funktioniert. Wenn Sie den Text ändern, wird sie nicht automatisch gesendet.',
  connectKeyBody:
    'Die Einrichtung von {provider} ist noch nicht abgeschlossen. Schließen Sie sie in den Einstellungen ab oder wählen Sie eine andere KI.',
  errNotConnected:
    'Es ist keine KI verbunden. Verbinden Sie zuerst ein Claude-, ChatGPT-, Codex- oder Antigravity-Abonnement oder eine kostenlose KI.',
  errNotInstalled: 'Das Programm {provider} wurde auf diesem PC nicht gefunden.',
  errSignedOut:
    'Die Anmeldung bei {provider} ist abgelaufen. Melden Sie sich erneut an, um fortzufahren.',
  errRateLimit: 'Das Limit des Abonnements {provider} ist aufgebraucht.',
  errRateLimitReset:
    'Das Limit des Abonnements {provider} ist aufgebraucht. Es wird um {time} zurückgesetzt.',
  errChatGptAppLimit:
    'Diese App hat die ChatGPT-Nutzung aufgebraucht, auf die sie zugreifen kann. Das kann das Limit des ganzen Tarifs sein oder ein Limit, das für diese App festgelegt wurde. Prüfen Sie es in ChatGPT unter Einstellungen → Nutzung.',
  errUnsafeTools:
    'Das Programm {provider} wurde mit eigenen aktivierten Tools gestartet; der Lauf wurde aus Sicherheitsgründen gestoppt.',
  errMeteredNotAccepted:
    'Die Verbindung {provider} wird nach Verbrauch abgerechnet und ist noch nicht freigegeben. Wählen Sie in den Verbindungseinstellungen „Trotzdem verwenden“, um sie zu nutzen.',
  errNeedsUpdate:
    'Das Programm {provider} ist für diese Funktion zu alt. Aktualisieren Sie es und versuchen Sie es erneut.',
  errHeadlessLimit: 'Das Stundenlimit für automatische Anfragen ist erreicht.',
  errHeadlessLimitReset:
    'Das Stundenlimit für automatische Anfragen ist erreicht. Anfragen sind ab {time} wieder möglich.',
  connectFreeHint:
    'Kein Abonnement? In den Einstellungen verbinden Sie in etwa einer Minute eine kostenlose KI.',
  actionConnectFree: 'Mit API-Schlüssel verbinden',
  errFreeLimit:
    'Das kostenlose Kontingent für heute ist aufgebraucht. Versuchen Sie es morgen erneut oder wählen Sie in den Einstellungen eine andere KI.',
  errFreeLimitReset:
    'Das kostenlose Kontingent für heute ist aufgebraucht. Ab {time} können Sie es wieder nutzen.',
  errFreeTierModel:
    'Für dieses Modell gibt es keine kostenlose Stufe, ein kostenloser Schlüssel kann es nicht nutzen. Wählen Sie ein Modell der kostenlosen Stufe (etwa ein Flash-Modell) oder aktivieren Sie die Abrechnung in der Konsole des Anbieters.',
  continueWith: 'Mit {provider} fortfahren',
  continueMeteredNote:
    'Die Verbindung {provider} ist kein Abonnement: Beim Fortfahren wird nach Verbrauch abgerechnet.',
  usageLine: '{percent} % verbraucht · Zurücksetzung um {time}',
  usageWindowFiveHour: '5-Stunden-Limit',
  usageWindowSevenDay: '7-Tage-Limit',
  noticeTitle: 'Bevor Sie die KI mit Ihrem Abonnement nutzen',
  noticeSend:
    'Dokumentinhalte und Ihre Unterhaltung werden über Ihr eigenes Konto an Anthropic, OpenAI oder Google gesendet. Jede Anfrage enthält außerdem Name, Titel und Beschreibung jedes Skills mit der Einstellung „KI entscheidet“; verwendete Skills und Skill-Dateien, die die KI liest, werden mitgesendet.',
  noticeTraining:
    'Ob diese Inhalte zum Training von KI verwendet werden, bestimmen die Einstellungen Ihres eigenen Kontos bei dem jeweiligen Unternehmen.',
  noticeCodexHistory:
    'Diese App schaltet das Speichern des Unterhaltungsverlaufs in Codex ab, Codex kann jedoch weiterhin eigene Diagnoseprotokolle auf diesem PC speichern.',
  noticePdfWholeDocument:
    'Im PDF-Editor können beim KI-Lesen von Seiten und beim Übersetzen von Dokumenten Bilder der Seiten und der gesamte Text des Dokuments gesendet werden.',
  noticeAck: 'Verstanden',
  codexNotice:
    'Ein Codex-Abonnement in einer App zu nutzen, ist keine von OpenAI offiziell empfohlene Methode.',
  truncatedNotice: 'Die Eingabe war zu lang; ein Teil wurde vor dem Senden abgeschnitten.',
  pickerAuto: 'Automatisch',
  pickerAutoUsing: 'Automatisch · {provider}',
  pickerAutoUsingModel: 'Automatisch · {provider} · {model}',
  pickerDefaultModel: 'Standardmodell',
  pickerDefaultModelNamed: 'Standardmodell · {model}',
  pickerSubscription: 'Abonnement',
  pickerPaid: 'Kostenpflichtig',
  pickerPaidTitle: 'Abrechnung nach Verbrauch, nicht durch ein Abonnement gedeckt',
  pickerNotConnected: 'KI verbinden',
  guideQuestion: 'Welche KI nutzen Sie bereits?',
  guidePathClaudeTitle: 'Ich habe ein kostenpflichtiges Claude-Abonnement',
  guidePathClaudeBody:
    'Ein Pro- oder Max-Tarif ist nötig. Mit einem kostenlosen Claude-Konto ist keine Verbindung möglich.',
  guidePathCodexTitle: 'Ich nutze ChatGPT',
  guidePathCodexBody:
    'Melden Sie sich mit Ihrem ChatGPT-Konto beim Codex-Programm von OpenAI an. Der kostenlose Tarif erlaubt nur wenig Nutzung.',
  guidePathFreeTitle: 'Noch keins davon',
  guidePathFreeBody:
    'Verbinden Sie in etwa einer Minute eine kostenlose KI. Solange Sie sie kostenlos nutzen, kann das Gesendete zur Verbesserung der KI dieses Unternehmens verwendet werden.',
  guideBack: 'Anderen Weg wählen',
  guideBadgeReady: 'Verbunden',
  guideBadgeInstalled: 'Installiert',
  guideBadgeCheck: 'Prüfung nötig',
  guideStepsLabel: 'Verbindungsschritte',
  stepInstall: 'Programm installieren',
  stepLogin: 'Anmelden',
  stepReady: 'Verbunden',
  installReturnNote:
    'Während des Downloads zeigt das Fenster einige Minuten lang möglicherweise nichts an. Lassen Sie es geöffnet. Wenn die Installation abgeschlossen ist, kehren Sie hierher zurück. Die App prüft dann von selbst erneut.',
  loginHowNote:
    'Beim Klicken öffnet sich ein Browser. Melden Sie sich mit Ihrem {vendor}-Konto an und klicken Sie auf Zulassen; die Verbindung wird dann von selbst hergestellt.',
  signingInStalledNote:
    'Hat sich im Browser keine Anmeldeseite geöffnet, öffnen Sie mit der Schaltfläche unten das Anmeldefenster. Sind Sie im Browser noch bei der Anmeldung, schließen Sie sie besser dort ab: Die Schaltfläche bricht diese Anmeldung ab und beginnt von vorn.',
  actionLoginWindowOpen: 'Anmeldefenster öffnen',
  loginUnfinishedNote:
    'Die Anmeldung wurde nicht abgeschlossen. Wenn der Browser einen Code zeigt, muss er in das Anmeldefenster eingefügt werden: Öffnen Sie das Fenster und melden Sie sich dort erneut an. Ein zuvor angezeigter Code gilt nicht mehr.',
  loginWindowTitle: 'Anmeldung bei {provider}',
  loginWindowIntro:
    'Dies ist das Anmeldefenster des Programms {provider}. Der englische Text darunter stammt vom Programm {provider}.',
  loginWindowStepBrowser:
    'Wenn sich die Anmeldeseite von {vendor} im Browser öffnet, melden Sie sich an und erlauben Sie den Zugriff. Dieses Fenster schließt sich dann von selbst.',
  loginWindowStepAddress:
    'Hat sich kein Browser geöffnet, markieren Sie die Adresse unten, die mit https:// beginnt, indem Sie mit der Maus darüberziehen, und kopieren Sie sie mit einem Rechtsklick. Fügen Sie sie in die Adressleiste Ihres Browsers ein, um die Anmeldeseite zu öffnen.',
  loginWindowStepCode:
    'Zeigt der Browser nach der Anmeldung einen Code, kopieren Sie den ganzen Code (mit seiner Kopieren-Schaltfläche, falls vorhanden). Klicken Sie einmal mit der rechten Maustaste in dieses Fenster, um ihn einzufügen, und drücken Sie dann die Eingabetaste. Dass der eingefügte Code nicht angezeigt wird, ist normal.',
  loginWindowStepInvalid:
    'Erscheint "Invalid code", wurde der Code nicht vollständig kopiert. Lassen Sie dieses Fenster offen, kopieren Sie den Code erneut und fügen Sie ihn ein.',
  loginWindowClosing:
    'Die Anmeldung wurde nicht abgeschlossen. Wenn Sie die Meldungen oben gelesen haben, drücken Sie die Eingabetaste, um dieses Fenster zu schließen. Um es erneut zu versuchen, klicken Sie noch einmal auf die Schaltfläche zum Anmelden.',
  actionCancelLogin: 'Anmeldung abbrechen',
  actionUpdate: 'Aktualisieren',
  updateNote:
    'Beim Klicken wird das offizielle Update von {vendor} in einem neuen Fenster ausgeführt. Wenn es dort fertig ist, kehren Sie hierher zurück.',
  guideInfoHint:
    'Klappt es immer noch nicht? Kopieren Sie die Verbindungsdaten und senden Sie sie an die Person, die Ihnen hilft. Sie enthalten weder Konto noch Dateipfade.',
  actionCopyInfo: 'Infos für Hilfe kopieren',
  copyInfoDone: 'Kopiert',
  actionConnectHelp: 'Jeden Schritt am Bildschirm ansehen (Seite auf Koreanisch)',
  guidePathChatGptBody:
    'Melden Sie sich mit Ihrem ChatGPT-Konto an und nutzen Sie Ihren Tarif. Keine Installation nötig. Der kostenlose Tarif erlaubt nur wenig Nutzung.',
  guideUseCodex: 'Nutzen Sie das Codex-Programm bereits auf diesem PC? Über Codex verbinden',
  guideUseDirect: 'Direkt in der App verbinden, ohne Codex',
  chatgptLoginNote:
    'Im Browser öffnet sich eine ChatGPT-Anmeldeseite. Melden Sie sich an und erlauben Sie dieser App, Ihren ChatGPT-Tarif zu nutzen; die Verbindung wird dann von selbst hergestellt.',
  chatgptLoginUnfinishedNote:
    'Die Anmeldung wurde nicht abgeschlossen. Drücken Sie erneut, um von vorn zu beginnen. Für die Verbindung müssen Sie die Nutzung Ihres ChatGPT-Tarifs erlauben.',
  chatgptLoginNoPlanNote:
    'Sie sind bei ChatGPT angemeldet, aber diese App hat keine Erlaubnis erhalten, Ihren Tarif zu nutzen. Drücken Sie erneut und erlauben Sie auf der Freigabeseite die Nutzung des Tarifs. Wenn Sie das bereits getan haben, bietet OpenAI diese Nutzung für Ihr Konto (zum Beispiel eines, das ein Unternehmen oder eine Schule verwaltet) oder Ihren Tarif möglicherweise nicht an. Sie können sich dann mit dem Programm Codex verbinden.',
  chatgptLoginDeniedNote:
    'Sie haben sich im Browser angemeldet, aber OpenAI hat diese Verbindung nicht angenommen, oder seine Antwort ließ sich nicht prüfen. Prüfen Sie, ob Datum und Uhrzeit dieses PCs stimmen, und drücken Sie dann erneut, um von vorn zu beginnen.',
  chatgptLoginNetworkNote:
    'Die Anmeldung konnte nicht abgeschlossen werden: OpenAI war nicht erreichbar, oder es hat sich kein Browser geöffnet. Prüfen Sie die Internetverbindung (auch Firmennetz, VPN oder Proxy) und drücken Sie dann erneut.',
  chatgptLoginWorkspacePolicyNote:
    'Dieses ChatGPT-Konto gehört zu einem Arbeitsbereich, den ein Unternehmen oder eine Schule verwaltet, und OpenAI erlaubt Apps nicht, den ChatGPT-Tarif eines Arbeitsbereichs zu nutzen. Der Administrator des Arbeitsbereichs hat keine Einstellung, mit der er diese App zulassen könnte; eine erneute Anmeldung hilft also nicht. Melden Sie sich mit einem persönlichen ChatGPT-Konto (Go, Plus oder Pro) an oder verbinden Sie sich über die Codex-Karte.',
  chatgptLoginNotAllowedNote:
    'Sie haben dieser App die Nutzung Ihres ChatGPT-Tarifs nicht erlaubt, oder der Browser kam mit einem Fehler von der Anmeldung zurück. Drücken Sie erneut, melden Sie sich an und erlauben Sie es auf der Freigabeseite.',
  chatgptSigningInNote:
    'Melden Sie sich im geöffneten Browser mit Ihrem ChatGPT-Konto an und erlauben Sie dieser App, Ihren Tarif zu nutzen. Die Verbindung wird von selbst hergestellt.',
  chatgptPlanNote:
    'Die KI in dieser App läuft über Ihren ChatGPT-Tarif. Wenn Sie die Verbindung trennen, gilt das nur für diese App; andere Programme auf diesem PC bleiben angemeldet.',
  actionContinueWithChatGpt: 'Mit ChatGPT fortfahren',
  actionManageUsage: 'Nutzung verwalten',
  browserPageDoneTitle: 'Wird in der App abgeschlossen',
  browserPageDoneBody:
    'Schließen Sie diesen Tab und kehren Sie zur App zurück. Die App schließt die Verbindung ab und zeigt Ihnen das Ergebnis.',
  browserPageFailedTitle: 'Die Verbindung wurde nicht hergestellt',
  browserPageFailedBody: 'Kehren Sie zur App zurück und versuchen Sie es erneut.',
  cardOff: 'In dieser App aus',
  offNote:
    'Diese App startet das Programm {provider} nicht und fragt auch seinen Status nicht ab. Die Anmeldung von {provider} auf diesem PC und die Nutzung im Terminal bleiben unverändert.',
  offElsewhereNote: 'Unter Einstellungen → KI können Sie es wieder verwenden.',
  offSwitchNote:
    '„In dieser App nicht verwenden“ lässt die Anmeldung von {provider} auf diesem PC bestehen und stoppt nur diese App. Abmelden gilt für den ganzen PC.',
  actionTurnOff: 'In dieser App nicht verwenden',
  actionTurnOn: 'Wieder verwenden',
  connectOffTitle: '{provider} ist in dieser App ausgeschaltet',
  connectOffBody:
    'Wählen Sie auf der Karte {provider} unter Einstellungen → KI „Wieder verwenden“ oder eine andere KI.',
  errOffInApp:
    '{provider} ist in dieser App ausgeschaltet, daher wurde nichts ausgeführt. Unter Einstellungen → KI können Sie es wieder verwenden.',
  guideBadgeOff: 'Aus',
  guidePathAntigravityTitle: 'Ich nutze Google Antigravity',
  guidePathAntigravityBody:
    'Melden Sie sich mit Ihrem Google-Konto im Antigravity-Programm von Google an, um Ihren Google-AI-Tarif zu nutzen.',
  antigravityCardNote:
    'Läuft im AI-Bereich und im Agentenmodus über das offizielle Antigravity-CLI-ACP-Protokoll. Nach den Bedingungen von Google können Mitarbeitende und Auftragnehmer von Google die ausgetauschten Inhalte einsehen, und sie können zur Verbesserung von Google-Produkten verwendet werden. Senden Sie daher keine vertraulichen Unterlagen. Ob sie zur Verbesserung genutzt werden, legen Sie in den Antigravity-Einstellungen fest. Nur ab 18 Jahren. Aus dieser App gestartet werden nach Erreichen des Tariflimits keine KI-Guthaben verbraucht.',
  copilotCardNote:
    'Diese Verbindung ist ein Test. „Automatisch“ wählt sie nicht; wählen Sie sie selbst aus, um sie zu nutzen. Sie funktioniert nur im KI-Bereich. Jede Anfrage verbraucht KI-Guthaben Ihres Copilot-Tarifs, und ein kostenloser Tarif kann schnell ausgeschöpft sein. Bei Einzeltarifen können die ausgetauschten Inhalte zum Training von Modellen verwendet werden, sofern Sie das nicht in den GitHub-Einstellungen abschalten. Senden Sie daher nichts Vertrauliches. Wenn Sie in der GitHub CLI angemeldet sind, wird diese Anmeldung verwendet. Google-Drive-Dokumente werden über diese Verbindung nicht gesendet.',
  errChatOnly:
    'Die Verbindung zu {provider} funktioniert nur im KI-Chat. Wählen Sie für diese Aufgabe unter Einstellungen → KI eine andere KI.',
  freeSolarDesc:
    'Bis zu 100 kostenlose Unterhaltungen pro Tag, ohne Anmeldung und ohne API-Schlüssel. Eine lange Aufgabe kann als mehrere Unterhaltungen zählen. Es wird nur genutzt, solange es eingeschaltet ist, und keine andere KI wechselt von selbst dorthin.',
  freeSolarTurnOn: 'Einschalten',
  freeSolarTurnOff: 'Ausschalten',
  freeSolarOn: 'Ein',
  freeSolarOff: 'Aus',
  freeSolarStarting: 'Wird gestartet…',
  freeSolarQuota:
    'Heute verbleibende kostenlose Unterhaltungen: {remaining}/{limit} (Zurücksetzung um Mitternacht koreanischer Zeit)',
  freeSolarPrivacy:
    'Solange es eingeschaltet ist, werden Ihre Unterhaltung und das Nutzungstoken dieser Installation an den Dienst Solar Free gesendet. Der Dienst bestimmt Land und Netzwerk anhand der Verbindungsadresse. Ohne die optionale Einwilligung werden Ihre Unterhaltungen nicht gespeichert.',
  errSolarDaily:
    'Die kostenlosen Unterhaltungen für heute sind aufgebraucht. Sie werden um Mitternacht koreanischer Zeit zurückgesetzt.',
  errSolarDailyReset:
    'Die kostenlosen Unterhaltungen für heute sind aufgebraucht. Ab {time} können Sie es wieder nutzen.',
  errSolarNetworkDaily:
    'Die kostenlose Nutzung dieses Netzwerks für heute ist aufgebraucht. Verwenden Sie ein anderes Netzwerk oder versuchen Sie es nach Mitternacht koreanischer Zeit erneut.',
  errSolarMonth:
    'Das Solar-Free-Kontingent dieses Monats ist aufgebraucht. Ab nächstem Monat ist es wieder verfügbar.',
  errSolarShared:
    'Die kostenlose Nutzung ist in diesem Netzwerk eingeschränkt, weil sie heute in mehreren Netzwerken verwendet wurde. In den heute bereits verwendeten Netzwerken funktioniert sie weiter.',
  errSolarTooNew:
    'Die kostenlose Nutzung ist vorübergehend eingeschränkt. Versuchen Sie es in einigen Stunden erneut.',
  errSolarRevoked:
    'Die kostenlose Nutzung wurde widerrufen. Schalten Sie Solar Free unter Einstellungen → KI erneut ein.',
  errSolarRegion:
    'Solar Free kann derzeit nicht aus dem Ausland neu gestartet werden. Versuchen Sie es später erneut.',
  errSolarNetwork: 'In diesem Netzwerk (Cloud oder Hosting) kann Solar Free nicht genutzt werden.',
  errSolarInstallLimit:
    'In diesem Netzwerk wurden zu viele Installationen gestartet. Versuchen Sie es morgen erneut.',
  errSolarPaused: 'Solar Free ist pausiert. Beim nächsten Start der App wird es erneut geprüft.',
  errSolarInstallsPaused:
    'Solar Free kann gerade nicht gestartet werden. Versuchen Sie es später erneut.',
  errSolarTooLarge:
    'Der Inhalt ist zu lang. Kürzen Sie die Unterhaltung und versuchen Sie es erneut.',
  errSolarRejected:
    'Die Anfrage konnte nicht verarbeitet werden. Kürzen Sie den Inhalt oder lassen Sie Bilder weg und versuchen Sie es erneut.',
  errSolarFailed: 'Die Anfrage konnte nicht verarbeitet werden.',
  errSolarUnavailable:
    'Ein vorübergehender Fehler ist aufgetreten. Versuchen Sie es gleich noch einmal.',
  errSolarUnreachable: 'Solar Free war nicht erreichbar. Prüfen Sie Ihre Internetverbindung.',
  errSolarOffTopic:
    'Solar Free ist nur für die Dokumentarbeit in dieser App gedacht. Wenn es um das Dokument ging, ergänzen Sie „in diesem Dokument“ und senden Sie die Anfrage erneut.',
  connectFreeSolarTitle: 'Solar Free ist ausgeschaltet',
  connectFreeSolarBody:
    'Schalten Sie Solar Free unter Einstellungen → KI ein, um es sofort ohne Anmeldung zu nutzen. Sie können auch eine andere KI wählen.',
  freeSolarQuotaLine: 'Heute noch {remaining} von {limit} kostenlosen Unterhaltungen',
  freeSolarQuotaTip: 'Heute noch {remaining} kostenlose Unterhaltungen',
  freeSolarStatusOn: 'Verbunden',
  freeSolarStatusInUse: 'Verbunden · in Verwendung',
  freeSolarStatusOff: 'Nicht verbunden',
  freeSolarBadgeFree: 'Kostenlos',
  freeSolarBadgeKey: 'Eigener Schlüssel',
  freeSolarKeyOpen: 'Eigenen Upstage-Schlüssel verwenden',
  freeSolarKeyTitle: 'Upstage-API-Schlüssel',
  freeSolarKeyMake: 'Schlüssel erstellen',
  freeSolarKeyConnect: 'Verbinden',
  freeSolarKeyCost: 'Mit Ihrem eigenen Upstage-Schlüssel wird Ihr Upstage-Konto belastet.',
  freeSolarKeyInUse: 'Ihr Upstage-Schlüssel · kein Tageslimit, wird Ihrem Upstage-Konto berechnet',
  freeSolarKeyDisconnect: 'Schlüssel trennen',
  freeSolarKeyInvalid:
    'Dieser Schlüssel kann nicht verwendet werden. Prüfen Sie, ob Sie ihn vollständig kopiert haben.',
  freeSolarKeyNetwork:
    'Der Schlüssel konnte nicht geprüft werden. Prüfen Sie die Internetverbindung und drücken Sie erneut.',
  freeSolarOtherAi: 'Andere KI einstellen',
  freeSolarExhausted:
    'Die {limit} Solar-Free-Unterhaltungen für heute sind aufgebraucht. Ab {time} können Sie es wieder kostenlos nutzen.',
  freeSolarStartTitle: 'Mit Solar Free starten',
  freeSolarStartBody:
    'Ohne Schlüssel und ohne Anmeldung, bis zu 100 Unterhaltungen pro Tag kostenlos. Eine lange Aufgabe kann als mehrere Unterhaltungen zählen. Was Sie an die KI senden, geht an Upstage; ohne die optionale Einwilligung werden Ihre Unterhaltungen nicht gespeichert.',
  guideOtherFreeTitle: 'Andere kostenlose KI verbinden',
  guideOtherFreeBody: 'OpenRouter oder Google Gemini verbinden.',
  freeSolarSectionTitle: 'Kostenlos nutzen',
  freeSolarSectionBody:
    'Auch ohne Abonnement können Sie eine kostenlose KI verbinden und sofort nutzen. Es gibt ein Tageslimit.',
  freeSolarProvidedBy: 'Kostenlose KI, bereitgestellt von Upstage',
  freeSolarOfferTitle: 'Jetzt mit Solar Free senden?',
  freeSolarOfferBody:
    'Ohne Anmeldung bis zu 100 Unterhaltungen am Tag kostenlos. Eine lange Aufgabe kann als mehrere Unterhaltungen zählen. Was Sie senden, geht an Upstage; ohne die optionale Einwilligung werden Ihre Unterhaltungen nicht gespeichert.',
  freeSolarOfferSend: 'Mit Solar Free senden',
  freeSolarOfferOther: 'Andere KI verbinden',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Erhoben von: Upstage',
  freeSolarNoticeLead:
    'Für die Bereitstellung von Solar Free werden die folgenden Informationen unabhängig von Ihrer Einwilligung automatisch erhoben.',
  freeSolarNoticeItems:
    'Daten: Verbindungsinformationen (IP), App-Installationstoken, Nutzungsaufzeichnungen des Dienstes\nZweck: Authentifizierung für Solar Free, Verwaltung des Nutzungslimits, Verhinderung von Missbrauch\nAufbewahrungsdauer: 1 Jahr',
  freeSolarPrivacyPolicy: 'Datenschutzerklärung',
  freeSolarDataLead:
    'Ihre Unterhaltungen werden nur gespeichert, wenn Sie beiden Punkten unten zustimmen. Ohne Zustimmung werden Ihre Unterhaltungen nur zum Erstellen der Antworten verwendet und nicht gespeichert.',
  freeSolarDataAll: 'Allen optionalen Punkten zustimmen',
  freeSolarDataUse: '[Optional] 1. Einwilligung in die Verwendung der Unterhaltungen',
  freeSolarDataUseDetail:
    'Ihre Unterhaltungen (Anfragen und Antworten) werden gespeichert und für Dienstdiagnose, Modellbewertung und Modelltraining verwendet.\nAufbewahrungsdauer: 1 Jahr\nModelle, in deren Training sie eingeflossen sind, werden nicht gelöscht.\nSie können die Einwilligung verweigern; die Nutzung von Solar Free wird dadurch nicht eingeschränkt.',
  freeSolarDataUseTerms: 'Nutzungsbedingungen, Artikel 22',
  freeSolarDataPersonal:
    '[Optional] 2. Einwilligung in die Erhebung und Verwendung personenbezogener Daten',
  freeSolarDataPersonalDetail:
    'Daten: in Ihren Unterhaltungen enthaltene personenbezogene Daten\nZweck: Dienstdiagnose, Modellbewertung, Modelltraining\nPersonenbezogene Daten wie Telefonnummern und E-Mail-Adressen werden vor dem Speichern unkenntlich gemacht.\nAufbewahrungsdauer: 1 Jahr\nSie können die Einwilligung verweigern; die Nutzung von Solar Free wird dadurch nicht eingeschränkt.',
  freeSolarDataDetails: 'Einzelheiten',
  freeSolarDataWithdraw:
    'Sie können dies jederzeit in den Einstellungen ausschalten. Danach wird nichts mehr gespeichert, und die gespeicherten Originaldaten werden nach 5 Tagen gelöscht.',
  freeSolarDataNoDrive:
    'Solange Sie eingewilligt haben, werden Google-Drive-Dateien nicht an Solar Free gesendet.',
  freeSolarDataAgreedOn: 'Zugestimmt am {date}',
  freeSolarDataWithdrawn:
    'Ab jetzt wird nichts mehr gespeichert. Die gespeicherten Originaldaten werden in 5 Tagen gelöscht.',
  freeSolarMinAge:
    'Solar Free ist nur für Personen ab 14 Jahren. Unter 14 Jahren ist die Einwilligung einer gesetzlichen Vertretung nötig.',
  freeSolarTermsName: 'die Nutzungsbedingungen von Upstage',
  freeSolarTermsPress: 'Mit [{button}] stimmen Sie {terms} zu.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
