import type { zh } from './zh'

export const nl = {
  aiAssistant: 'AI-assistent',
  cardChecking: 'Controleren…',
  cardNotInstalled: 'Niet geïnstalleerd',
  cardSignedOut: 'Niet aangemeld',
  cardSigningIn: 'Bezig met aanmelden…',
  cardReady: 'Verbonden',
  cardReadyPlan: 'Verbonden · {plan}',
  cardMetered: 'Aangemeld, maar niet met een abonnement',
  cardMeteredAccepted: 'In gebruik · betaald per verbruik',
  cardError: 'De verbinding kon niet worden gecontroleerd',
  cardErrNeedsUpdate:
    'Het programma {provider} op deze pc is te oud. Werk het bij en controleer daarna opnieuw.',
  cardErrNeedsUpdateVersion:
    'Het programma {provider} op deze pc ({version}) is te oud; {minimum} of nieuwer is nodig. Voer {command} uit in een terminal en controleer daarna opnieuw.',
  cardErrNeedsUpdatePath: 'Bestand dat deze app uitvoert:',
  cardErrNeedsUpdateWindows:
    'Als je {provider} in WSL (Ubuntu) of in een andere map bijwerkt, verandert dit bestand niet. Voer {command} uit in Windows PowerShell.',
  claudeDesktopNote:
    'De Claude-desktopapp is niet Claude Code, dat deze app uitvoert. Claude Code is een apart programma voor de terminal, dus de desktopapp installeren of bijwerken verandert het niet.',
  cardErrTimeout:
    'Het programma {provider} heeft niet op tijd gereageerd. Controleer het zo dadelijk opnieuw.',
  cardErrFailed: 'Er ging iets mis bij het controleren van {provider}. Controleer het opnieuw.',
  actionInstall: 'Installeren',
  actionLogin: 'Aanmelden',
  actionLoginWindow: 'Browser niet geopend?',
  actionLoginWithCode: 'Toont de browser een code?',
  actionLoginBrowser: 'In de browser aanmelden',
  actionRecheck: 'Opnieuw controleren',
  actionAcceptMetered: 'Toch gebruiken',
  actionInstallHelp: 'Officiële installatiehandleiding',
  actionOpenSettings: 'Instellingen openen',
  actionDismiss: 'Sluiten',
  actionSwitchAccount: 'Aanmelden met een ander account',
  actionLogout: 'Afmelden',
  installNote:
    'De officiële installatieopdracht van {vendor} wordt uitgevoerd in een nieuw terminalvenster.',
  loginNote: 'De aanmeldpagina die wordt geopend is van {vendor} zelf.',
  signingInBrowserNote:
    'Meld je in de geopende browser aan bij je {vendor}-account en sta toegang toe. De verbinding komt vanzelf tot stand als je klaar bent.',
  signingInWindowNote:
    'Volg de aanwijzingen bovenaan het aanmeldvenster dat net is geopend. Meld je aan op de pagina van {vendor} die in je browser is geopend: het venster sluit dan vanzelf en de verbinding komt tot stand. Een aanmeldpagina die al eerder open stond, werkt niet meer; sluit die.',
  meteredWarning: 'Dit is geen abonnement: je betaalt voor wat je gebruikt.',
  meteredMeaning:
    'Deze aanmelding gebruikt een API-sleutel of een account met betaling per verbruik, of het type kon niet worden vastgesteld. Met ‘Toch gebruiken’ draait AI via deze verbinding en wordt elk verzoek bij dat account in rekening gebracht.',
  connectTitle: 'Koppel een AI om te beginnen',
  connectBody:
    'De AI werkt met het Claude-, ChatGPT- of Google Antigravity-abonnement dat je al hebt. Er is geen API-sleutel nodig.',
  connectProviderTitle: 'De verbinding {provider} is nu niet bruikbaar',
  connectRequestHeld:
    'Uw verzoek wordt verzonden zodra de verbinding werkt. Als u de tekst wijzigt, wordt het niet automatisch verzonden.',
  connectKeyBody:
    'De configuratie van {provider} is nog niet af. Rond die af in Instellingen of kies een andere AI.',
  errNotConnected:
    'Er is geen AI verbonden. Verbind eerst een Claude-, ChatGPT-, Codex- of Antigravity-abonnement, of een gratis AI.',
  errNotInstalled: 'Het programma {provider} is niet gevonden op deze pc.',
  errSignedOut: 'De aanmelding bij {provider} is verlopen. Meld je opnieuw aan om door te gaan.',
  errRateLimit: 'De limiet van het abonnement {provider} is bereikt.',
  errRateLimitReset:
    'De limiet van het abonnement {provider} is bereikt. Deze wordt om {time} hersteld.',
  errChatGptAppLimit:
    'Deze app heeft het ChatGPT-gebruik opgebruikt waarover hij beschikt. Dat kan de limiet van je hele abonnement zijn of een limiet die voor deze app is ingesteld. Controleer het in ChatGPT onder Instellingen → Gebruik.',
  errUnsafeTools:
    'Het programma {provider} is gestart met eigen hulpmiddelen ingeschakeld; de uitvoering is uit veiligheid gestopt.',
  errMeteredNotAccepted:
    'De verbinding {provider} wordt per verbruik betaald en je hebt die nog niet toegestaan. Kies ‘Toch gebruiken’ in de verbindingsinstellingen om deze te gebruiken.',
  errNeedsUpdate:
    'Het programma {provider} is te oud voor deze functie. Werk het bij en probeer het opnieuw.',
  errHeadlessLimit: 'De uurlimiet voor automatische verzoeken is bereikt.',
  errHeadlessLimitReset:
    'De uurlimiet voor automatische verzoeken is bereikt. Verzoeken zijn weer mogelijk om {time}.',
  connectFreeHint:
    'Geen abonnement? In Instellingen koppel je in ongeveer een minuut een gratis AI.',
  actionConnectFree: 'Verbinden met een API-sleutel',
  errFreeLimit:
    'Het gratis tegoed van vandaag is op. Probeer het morgen opnieuw of kies een andere AI in Instellingen.',
  errFreeLimitReset: 'Het gratis tegoed van vandaag is op. Je kunt het weer gebruiken om {time}.',
  errFreeTierModel:
    'Dit model heeft geen gratis niveau, dus een gratis sleutel kan het niet gebruiken. Kies een model dat onder het gratis niveau valt (zoals een Flash-model) of zet facturering aan in de console van de aanbieder.',
  continueWith: 'Doorgaan met {provider}',
  continueMeteredNote:
    'De verbinding {provider} is geen abonnement: doorgaan wordt per verbruik in rekening gebracht.',
  usageLine: '{percent}% gebruikt · herstelt om {time}',
  usageWindowFiveHour: 'Limiet per 5 uur',
  usageWindowSevenDay: 'Limiet per 7 dagen',
  noticeTitle: 'Voordat je AI met je abonnement gebruikt',
  noticeSend:
    'De inhoud van het document en je gesprek worden onder je eigen account naar Anthropic, OpenAI of Google verzonden. Elk verzoek bevat ook de naam, titel en beschrijving van elke vaardigheid die op ‘AI beslist’ staat; gebruikte vaardigheden en vaardigheidsbestanden die de AI leest, worden ook verzonden.',
  noticeTraining:
    'Of die inhoud wordt gebruikt om AI te trainen, wordt bepaald door de instellingen van je eigen account bij dat bedrijf.',
  noticeCodexHistory:
    'Deze app zet het opslaan van de gespreksgeschiedenis in Codex uit, maar Codex kan nog steeds eigen diagnostische logboeken op deze pc bewaren.',
  noticePdfWholeDocument:
    'In de pdf-editor kunnen het lezen van pagina’s met AI en het vertalen van documenten afbeeldingen van de pagina’s en de volledige tekst van het document versturen.',
  noticeAck: 'Begrepen',
  codexNotice:
    'Een Codex-abonnement gebruiken in een app is geen methode die OpenAI officieel aanbeveelt.',
  truncatedNotice: 'De invoer was te lang; een deel is afgekapt voordat deze werd verzonden.',
  pickerAuto: 'Automatisch',
  pickerAutoUsing: 'Automatisch · {provider}',
  pickerAutoUsingModel: 'Automatisch · {provider} · {model}',
  pickerDefaultModel: 'Standaardmodel',
  pickerDefaultModelNamed: 'Standaardmodel · {model}',
  pickerSubscription: 'Abonnement',
  pickerPaid: 'Betaald',
  pickerPaidTitle: 'Betaald per verbruik, valt niet onder een abonnement',
  pickerNotConnected: 'AI koppelen',
  guideQuestion: 'Welke AI gebruik je al?',
  guidePathClaudeTitle: 'Ik heb een betaald Claude-abonnement',
  guidePathClaudeBody:
    'Je hebt een Pro- of Max-abonnement nodig. Met een gratis Claude-account lukt verbinden niet.',
  guidePathCodexTitle: 'Ik gebruik ChatGPT',
  guidePathCodexBody:
    'Meld je met je ChatGPT-account aan bij het Codex-programma van OpenAI. Met het gratis abonnement kun je maar weinig gebruiken.',
  guidePathFreeTitle: 'Nog geen van deze',
  guidePathFreeBody:
    'Koppel in ongeveer een minuut een gratis AI. Zolang je die gratis gebruikt, kan wat je verstuurt worden gebruikt om de AI van dat bedrijf te verbeteren.',
  guideBack: 'Een andere manier kiezen',
  guideBadgeReady: 'Verbonden',
  guideBadgeInstalled: 'Geïnstalleerd',
  guideBadgeCheck: 'Controleren',
  guideStepsLabel: 'Verbindingsstappen',
  stepInstall: 'Programma installeren',
  stepLogin: 'Aanmelden',
  stepReady: 'Verbonden',
  installReturnNote:
    'Tijdens het downloaden kan dat venster een paar minuten niets tonen. Laat het open. Kom hier terug als de installatie klaar is. De app controleert dan vanzelf opnieuw.',
  loginHowNote:
    'Als je erop klikt, opent er een browser. Meld je aan met je {vendor}-account en klik op Toestaan; de verbinding komt vanzelf tot stand.',
  signingInStalledNote:
    'Is er in je browser geen aanmeldpagina geopend, open dan het aanmeldvenster met de knop hieronder. Ben je nog bezig met aanmelden in de browser, maak het dan daar af: de knop stopt die aanmelding en begint helemaal opnieuw.',
  actionLoginWindowOpen: 'Aanmeldvenster openen',
  loginUnfinishedNote:
    'Het aanmelden is niet afgerond. Als de browser een code toont, moet die in het aanmeldvenster worden geplakt: open het venster en meld daar opnieuw aan. Een eerder getoonde code werkt niet meer.',
  loginWindowTitle: 'Aanmelden bij {provider}',
  loginWindowIntro:
    'Dit is het aanmeldvenster van het programma {provider}. De Engelse tekst hieronder komt van het programma {provider}.',
  loginWindowStepBrowser:
    'Als de aanmeldpagina van {vendor} in je browser opent, meld je dan aan en sta toegang toe. Dit venster sluit daarna vanzelf.',
  loginWindowStepAddress:
    'Is er geen browser geopend, sleep dan met de muis over het adres hieronder dat met https:// begint om het te selecteren, en klik met de rechtermuisknop om het te kopiëren. Plak het in de adresbalk van je browser om de aanmeldpagina te openen.',
  loginWindowStepCode:
    'Toont de browser na het aanmelden een code, kopieer dan de hele code (gebruik de kopieerknop als die er is). Klik één keer met de rechtermuisknop in dit venster om hem te plakken en druk daarna op Enter. Het is normaal dat de geplakte code niet zichtbaar is.',
  loginWindowStepInvalid:
    'Zie je "Invalid code", dan is de code niet helemaal gekopieerd. Laat dit venster open, kopieer de code opnieuw en plak hem.',
  loginWindowClosing:
    'Het aanmelden is niet voltooid. Druk op Enter om dit venster te sluiten als je de berichten hierboven hebt gelezen. Wil je het opnieuw proberen, klik dan nog een keer op de aanmeldknop.',
  actionCancelLogin: 'Aanmelden annuleren',
  actionUpdate: 'Bijwerken',
  updateNote:
    'Als je erop klikt, wordt de officiële update van {vendor} in een nieuw venster uitgevoerd. Kom hier terug als die daar klaar is.',
  guideInfoHint:
    'Lukt het nog steeds niet? Kopieer de verbindingsgegevens en stuur ze naar degene die je helpt. Er staan geen account en geen bestandspaden in.',
  actionCopyInfo: 'Gegevens kopiëren voor hulp',
  copyInfoDone: 'Gekopieerd',
  actionConnectHelp: 'Bekijk elke stap op het scherm (pagina in het Koreaans)',
  guidePathChatGptBody:
    'Meld je aan met je ChatGPT-account en gebruik je abonnement. Je hoeft niets te installeren. Met het gratis abonnement kun je maar weinig gebruiken.',
  guideUseCodex: 'Gebruik je het Codex-programma al op deze pc? Verbinden via Codex',
  guideUseDirect: 'Rechtstreeks in de app verbinden, zonder Codex',
  chatgptLoginNote:
    'Er opent een aanmeldpagina van ChatGPT in je browser. Meld je aan en sta deze app toe je ChatGPT-abonnement te gebruiken; de verbinding komt dan vanzelf tot stand.',
  chatgptLoginUnfinishedNote:
    'Het aanmelden is niet afgerond. Druk nogmaals om opnieuw te beginnen. Voor de verbinding moet je toestaan dat je ChatGPT-abonnement wordt gebruikt.',
  chatgptLoginNoPlanNote:
    'Je bent aangemeld bij ChatGPT, maar deze app heeft geen toestemming gekregen om je abonnement te gebruiken. Druk nogmaals en sta het gebruik van je abonnement toe op de toestemmingspagina. Heb je dat al gedaan, dan biedt OpenAI dit gebruik misschien niet aan voor je account (bijvoorbeeld een account dat een bedrijf of school beheert) of je abonnement. Je kunt dan verbinden met het programma Codex.',
  chatgptLoginDeniedNote:
    'Je bent in de browser aangemeld, maar OpenAI heeft deze verbinding niet geaccepteerd, of het antwoord kon niet worden gecontroleerd. Controleer of de datum en tijd van deze pc kloppen en druk dan nogmaals om opnieuw te beginnen.',
  chatgptLoginNetworkNote:
    'Het aanmelden kon niet worden afgerond: OpenAI was niet bereikbaar of er ging geen browser open. Controleer de internetverbinding (ook een bedrijfsnetwerk, VPN of proxy) en druk dan nogmaals.',
  chatgptLoginWorkspacePolicyNote:
    'Dit ChatGPT-account hoort bij een werkruimte die door een bedrijf of school wordt beheerd, en OpenAI staat apps niet toe het ChatGPT-abonnement van een werkruimte te gebruiken. De beheerder van de werkruimte heeft geen instelling om deze app toe te staan, dus opnieuw inloggen helpt niet. Log in met een persoonlijk ChatGPT-account (Go, Plus of Pro) of maak verbinding via de Codex-kaart.',
  chatgptLoginNotAllowedNote:
    'Je hebt deze app niet toegestaan je ChatGPT-abonnement te gebruiken, of de browser kwam met een fout terug van het aanmelden. Druk nogmaals, meld je aan en geef toestemming op de toestemmingspagina.',
  chatgptSigningInNote:
    'Meld je in de geopende browser aan met je ChatGPT-account en sta deze app toe je abonnement te gebruiken. De verbinding komt vanzelf tot stand.',
  chatgptPlanNote:
    'AI in deze app draait op je ChatGPT-abonnement. Als je de verbinding verbreekt, geldt dat alleen voor deze app; andere programma’s op deze pc blijven aangemeld.',
  actionContinueWithChatGpt: 'Doorgaan met ChatGPT',
  actionManageUsage: 'Gebruik beheren',
  browserPageDoneTitle: 'Wordt afgerond in de app',
  browserPageDoneBody:
    'Sluit dit tabblad en ga terug naar de app. De app rondt de verbinding af en laat je het resultaat zien.',
  browserPageFailedTitle: 'De verbinding is niet gelukt',
  browserPageFailedBody: 'Ga terug naar de app en probeer het opnieuw.',
  cardOff: 'Uit in deze app',
  offNote:
    'Deze app start het programma {provider} niet en controleert de status niet. De aanmelding van {provider} op deze pc en het gebruik in een terminal blijven zoals ze zijn.',
  offElsewhereNote: 'Je kunt het weer gebruiken via Instellingen → AI.',
  offSwitchNote:
    '"Niet gebruiken in deze app" laat de aanmelding van {provider} op deze pc staan en stopt alleen deze app. Afmelden geldt voor de hele pc.',
  actionTurnOff: 'Niet gebruiken in deze app',
  actionTurnOn: 'Weer gebruiken',
  connectOffTitle: '{provider} staat uit in deze app',
  connectOffBody:
    'Klik op "Weer gebruiken" bij {provider} in Instellingen → AI, of kies een andere AI.',
  errOffInApp:
    '{provider} staat uit in deze app, dus er is niets uitgevoerd. Je kunt het weer gebruiken via Instellingen → AI.',
  guideBadgeOff: 'Uit',
  guidePathAntigravityTitle: 'Ik gebruik Google Antigravity',
  guidePathAntigravityBody:
    'Log met je Google-account in bij het Antigravity-programma van Google om je Google AI-abonnement te gebruiken.',
  antigravityCardNote:
    'Werkt in het AI-paneel en in de agentmodus via het officiële ACP-protocol van Antigravity CLI. Volgens de voorwaarden van Google kunnen medewerkers en contractanten van Google bekijken wat wordt uitgewisseld en kan het worden gebruikt om Google-producten te verbeteren. Stuur daarom geen vertrouwelijk materiaal. Of het voor verbetering wordt gebruikt, stel je in bij Antigravity. Alleen voor 18 jaar en ouder. Vanuit deze app wordt na het bereiken van de limiet van je abonnement geen AI-tegoed gebruikt.',
  copilotCardNote:
    'Deze verbinding is een proef. ‘Automatisch’ kiest deze niet; selecteer de verbinding zelf om haar te gebruiken. Ze werkt alleen in het AI-paneel. Elk verzoek kost AI-tegoed van je Copilot-abonnement, en een gratis abonnement kan snel aan de limiet zitten. Bij individuele abonnementen kan wat je uitwisselt worden gebruikt om modellen te trainen, tenzij je dat in de GitHub-instellingen uitzet. Stuur dus niets vertrouwelijks. Als je bij de GitHub CLI bent aangemeld, wordt die aanmelding gebruikt. Google Drive-documenten worden niet via deze verbinding verzonden.',
  errChatOnly:
    'De verbinding met {provider} werkt alleen in de AI-chat. Kies voor deze taak een andere AI in Instellingen → AI.',
  freeSolarDesc:
    'Tot 100 gratis gesprekken per dag, zonder inloggen en zonder API-sleutel. Een lange taak kan als meerdere gesprekken tellen. Het wordt alleen gebruikt zolang het aanstaat, en geen andere AI schakelt er vanzelf naar over.',
  freeSolarTurnOn: 'Aanzetten',
  freeSolarTurnOff: 'Uitzetten',
  freeSolarOn: 'Aan',
  freeSolarOff: 'Uit',
  freeSolarStarting: 'Bezig met starten…',
  freeSolarQuota:
    'Gratis gesprekken over vandaag: {remaining}/{limit} (reset om middernacht Koreaanse tijd)',
  freeSolarPrivacy:
    'Zolang het aanstaat, worden je gesprek en het gratis gebruikstoken van deze installatie naar de dienst Solar Free gestuurd. De dienst bepaalt land en netwerk aan de hand van het verbindingsadres. Zonder de optionele toestemming worden je gesprekken niet opgeslagen.',
  errSolarDaily:
    'De gratis gesprekken van vandaag zijn op. Ze worden om middernacht Koreaanse tijd gereset.',
  errSolarDailyReset:
    'De gratis gesprekken van vandaag zijn op. Vanaf {time} kun je het weer gebruiken.',
  errSolarNetworkDaily:
    'Het gratis gebruik van dit netwerk voor vandaag is op. Gebruik een ander netwerk of probeer het na middernacht Koreaanse tijd opnieuw.',
  errSolarMonth:
    'Het Solar Free-tegoed van deze maand is op. Volgende maand kun je het weer gebruiken.',
  errSolarShared:
    'Het gratis gebruik is op dit netwerk beperkt omdat het vandaag vanaf meerdere netwerken is gebruikt. Op de netwerken die je vandaag al gebruikte, werkt het nog.',
  errSolarTooNew:
    'Het gratis gebruik is een tijdje beperkt. Probeer het over een paar uur opnieuw.',
  errSolarRevoked:
    'De toestemming voor gratis gebruik is ingetrokken. Zet Solar Free opnieuw aan via Instellingen → AI.',
  errSolarRegion:
    'Solar Free kan nu niet vanuit het buitenland worden gestart. Probeer het later opnieuw.',
  errSolarNetwork: 'Solar Free kan niet worden gebruikt op dit netwerk (cloud of hosting).',
  errSolarInstallLimit:
    'Te veel installaties op dit netwerk zijn met gratis gebruik begonnen. Probeer het morgen opnieuw.',
  errSolarPaused:
    'Solar Free is gepauzeerd. Bij de volgende start van de app wordt het opnieuw gecontroleerd.',
  errSolarInstallsPaused: 'Solar Free kan nu niet worden gestart. Probeer het later opnieuw.',
  errSolarTooLarge: 'De inhoud is te lang. Maak het gesprek korter en probeer het opnieuw.',
  errSolarRejected:
    'Het verzoek kon niet worden verwerkt. Maak de inhoud korter of laat afbeeldingen weg en probeer het opnieuw.',
  errSolarFailed: 'Het verzoek kon niet worden verwerkt.',
  errSolarUnavailable: 'Er is een tijdelijke fout opgetreden. Probeer het zo opnieuw.',
  errSolarUnreachable: 'Solar Free was niet bereikbaar. Controleer je internetverbinding.',
  errSolarOffTopic:
    'Solar Free is alleen voor documentwerk in deze app. Ging je verzoek over het document, zet er dan “in dit document” bij en stuur het opnieuw.',
  connectFreeSolarTitle: 'Solar Free staat uit',
  connectFreeSolarBody:
    'Zet Solar Free aan via Instellingen → AI om het meteen te gebruiken, zonder inloggen. Je kunt ook een andere AI kiezen.',
  freeSolarQuotaLine: 'Vandaag nog {remaining} van {limit} gratis gesprekken',
  freeSolarQuotaTip: 'Vandaag nog {remaining} gratis gesprekken',
  freeSolarStatusOn: 'Verbonden',
  freeSolarStatusInUse: 'Verbonden · in gebruik',
  freeSolarStatusOff: 'Niet verbonden',
  freeSolarBadgeFree: 'Gratis',
  freeSolarBadgeKey: 'Eigen sleutel',
  freeSolarKeyOpen: 'Mijn eigen Upstage-sleutel gebruiken',
  freeSolarKeyTitle: 'Upstage-API-sleutel',
  freeSolarKeyMake: 'Sleutel maken',
  freeSolarKeyConnect: 'Verbinden',
  freeSolarKeyCost: 'Met je eigen Upstage-sleutel wordt je Upstage-account belast.',
  freeSolarKeyInUse: 'Je Upstage-sleutel · geen daglimiet, kosten op je Upstage-account',
  freeSolarKeyDisconnect: 'Sleutel loskoppelen',
  freeSolarKeyInvalid:
    'Deze sleutel kan niet worden gebruikt. Controleer of je de hele sleutel hebt gekopieerd.',
  freeSolarKeyNetwork:
    'De sleutel kon niet worden gecontroleerd. Controleer je internetverbinding en druk nogmaals.',
  freeSolarOtherAi: 'Andere AI-instellingen',
  freeSolarExhausted:
    'De {limit} Solar Free-gesprekken van vandaag zijn op. Vanaf {time} kun je het weer gratis gebruiken.',
  freeSolarStartTitle: 'Beginnen met Solar Free',
  freeSolarStartBody:
    'Zonder sleutel en zonder aanmelden, tot 100 gratis gesprekken per dag. Een lange taak kan als meerdere gesprekken tellen. Wat je naar de AI stuurt, gaat naar Upstage; zonder de optionele toestemming worden je gesprekken niet opgeslagen.',
  guideOtherFreeTitle: 'Andere gratis AI verbinden',
  guideOtherFreeBody: 'OpenRouter of Google Gemini verbinden.',
  freeSolarSectionTitle: 'Gratis gebruiken',
  freeSolarSectionBody:
    'Ook zonder abonnement kun je een gratis AI verbinden en meteen gebruiken. Er geldt een daglimiet.',
  freeSolarProvidedBy: 'Gratis AI aangeboden door Upstage',
  freeSolarOfferTitle: 'Nu met Solar Free versturen?',
  freeSolarOfferBody:
    'Tot 100 gesprekken per dag gratis, zonder inloggen. Een lange taak kan als meerdere gesprekken tellen. Wat je verstuurt gaat naar Upstage; zonder de optionele toestemming worden je gesprekken niet opgeslagen.',
  freeSolarOfferSend: 'Versturen met Solar Free',
  freeSolarOfferOther: 'Andere AI koppelen',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Verzameld door: Upstage',
  freeSolarNoticeLead:
    'Voor het leveren van Solar Free worden de volgende gegevens automatisch verzameld, ongeacht of je toestemming geeft.',
  freeSolarNoticeItems:
    'Gegevens: verbindingsgegevens (IP), installatietoken van de app, gebruiksgegevens van de dienst\nDoel: authenticatie voor Solar Free, beheer van de gebruikslimiet, voorkomen van misbruik\nBewaartermijn: 1 jaar',
  freeSolarPrivacyPolicy: 'Privacybeleid',
  freeSolarDataLead:
    'Je gesprekken worden alleen opgeslagen als je met beide punten hieronder instemt. Anders worden ze alleen gebruikt om antwoorden te maken en niet opgeslagen.',
  freeSolarDataAll: 'Met alle optionele punten instemmen',
  freeSolarDataUse: '[Optioneel] 1. Toestemming voor het gebruik van gesprekken',
  freeSolarDataUseDetail:
    'Je gesprekken (verzoeken en antwoorden) worden opgeslagen en gebruikt voor diagnose van de dienst, evaluatie van modellen en training van modellen.\nBewaartermijn: 1 jaar\nModellen die ermee zijn getraind, worden niet verwijderd.\nJe kunt toestemming weigeren; weigeren beperkt het gebruik van Solar Free niet.',
  freeSolarDataUseTerms: 'Gebruiksvoorwaarden, artikel 22',
  freeSolarDataPersonal:
    '[Optioneel] 2. Toestemming voor het verzamelen en gebruiken van persoonsgegevens',
  freeSolarDataPersonalDetail:
    'Gegevens: persoonsgegevens in je gesprekken\nDoel: diagnose van de dienst, evaluatie van modellen, training van modellen\nPersoonsgegevens zoals telefoonnummers en e-mailadressen worden afgeschermd voordat ze worden opgeslagen.\nBewaartermijn: 1 jaar\nJe kunt toestemming weigeren; weigeren beperkt het gebruik van Solar Free niet.',
  freeSolarDataDetails: 'Meer details',
  freeSolarDataWithdraw:
    'Je kunt dit altijd uitzetten in Instellingen. Daarna wordt niets meer opgeslagen en worden de opgeslagen oorspronkelijke gegevens na 5 dagen verwijderd.',
  freeSolarDataNoDrive:
    'Zolang de toestemming aanstaat, worden Google Drive-bestanden niet naar Solar Free gestuurd.',
  freeSolarDataAgreedOn: 'Ingestemd op {date}',
  freeSolarDataWithdrawn:
    'Vanaf nu wordt niets meer opgeslagen. De opgeslagen oorspronkelijke gegevens worden over 5 dagen verwijderd.',
  freeSolarMinAge:
    'Solar Free is alleen voor mensen van 14 jaar en ouder. Onder de 14 jaar is toestemming van een wettelijke vertegenwoordiger nodig.',
  freeSolarTermsName: 'de gebruiksvoorwaarden van Upstage',
  freeSolarTermsPress: 'Door op [{button}] te drukken, ga je akkoord met {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
