import type { zh } from './zh'

export const it = {
  aiAssistant: 'Assistente IA',
  cardChecking: 'Verifica in corso…',
  cardNotInstalled: 'Non installato',
  cardSignedOut: 'Accesso non effettuato',
  cardSigningIn: 'Accesso in corso…',
  cardReady: 'Connesso',
  cardReadyPlan: 'Connesso · {plan}',
  cardMetered: 'Accesso effettuato, ma non con un abbonamento',
  cardMeteredAccepted: 'In uso · addebito a consumo',
  cardError: 'Impossibile verificare la connessione',
  cardErrNeedsUpdate:
    'Il programma {provider} su questo PC è troppo vecchio. Aggiornalo, poi verifica di nuovo.',
  cardErrNeedsUpdateVersion:
    'Il programma {provider} su questo PC ({version}) è troppo vecchio; serve la {minimum} o successiva. Esegui {command} in un terminale, poi verifica di nuovo.',
  cardErrNeedsUpdatePath: 'File eseguito da questa app:',
  cardErrNeedsUpdateWindows:
    'Aggiornare {provider} dentro WSL (Ubuntu) o in un’altra cartella non modifica questo file. Esegui {command} in Windows PowerShell.',
  claudeDesktopNote:
    "L'app desktop di Claude non è Claude Code, che è ciò che questa app esegue. Claude Code è un programma separato che si usa nel terminale, quindi installare o aggiornare l'app desktop non lo modifica.",
  cardErrTimeout:
    'Il programma {provider} non ha risposto in tempo. Verifica di nuovo tra un momento.',
  cardErrFailed:
    'Si è verificato un problema durante la verifica di {provider}. Verifica di nuovo.',
  actionInstall: 'Installa',
  actionLogin: 'Accedi',
  actionLoginWindow: 'Il browser non si è aperto?',
  actionLoginWithCode: 'Il browser mostra un codice?',
  actionLoginBrowser: 'Accedi nel browser',
  actionRecheck: 'Verifica di nuovo',
  actionAcceptMetered: 'Usa comunque',
  actionInstallHelp: 'Guida ufficiale all’installazione',
  actionOpenSettings: 'Apri impostazioni',
  actionDismiss: 'Chiudi',
  actionSwitchAccount: 'Accedi con un altro account',
  actionLogout: 'Esci',
  installNote:
    'Il comando di installazione ufficiale di {vendor} viene eseguito in una nuova finestra del terminale.',
  loginNote: 'La pagina di accesso che si apre è quella di {vendor}.',
  signingInBrowserNote:
    'Accedi al tuo account {vendor} nel browser che si è aperto e consenti l’accesso. La connessione avviene da sola quando hai finito.',
  signingInWindowNote:
    'Segui le indicazioni in alto nella finestra di accesso appena aperta. Accedi nella pagina di {vendor} che si è aperta nel browser: la finestra si chiude da sola e la connessione si completa. Una pagina di accesso aperta prima non funziona più; chiudila.',
  meteredWarning: 'Non è un abbonamento: paghi in base a quanto usi.',
  meteredMeaning:
    'Questo accesso usa una chiave API o un account a consumo, oppure non è stato possibile confermarne il tipo. Con “Usa comunque” l’IA funziona su questa connessione e ogni richiesta viene addebitata a quell’account.',
  connectTitle: 'Collega un’IA per iniziare',
  connectBody:
    'L’IA funziona con l’abbonamento Claude, ChatGPT o Google Antigravity che hai già. Non serve alcuna chiave API.',
  connectProviderTitle: 'La connessione {provider} non è utilizzabile al momento',
  connectRequestHeld:
    'La richiesta verrà inviata appena la connessione funzionerà. Se modifichi il testo, non verrà inviata automaticamente.',
  connectKeyBody:
    'La configurazione di {provider} non è completa. Completala nelle Impostazioni oppure scegli un’altra IA.',
  errNotConnected:
    'Nessuna IA connessa. Collega prima un abbonamento Claude, ChatGPT, Codex o Antigravity, oppure un’IA gratuita.',
  errNotInstalled: 'Il programma {provider} non è stato trovato su questo PC.',
  errSignedOut: 'L’accesso a {provider} è scaduto. Accedi di nuovo per continuare.',
  errRateLimit: 'Il limite dell’abbonamento {provider} è stato raggiunto.',
  errRateLimitReset:
    'Il limite dell’abbonamento {provider} è stato raggiunto. Si azzera alle {time}.',
  errChatGptAppLimit:
    'Questa app ha esaurito l’utilizzo di ChatGPT a sua disposizione. Può trattarsi del limite dell’intero piano o di un limite impostato per questa app. Controlla in ChatGPT, in Impostazioni → Utilizzo.',
  errUnsafeTools:
    'Il programma {provider} è stato avviato con i propri strumenti attivi, quindi l’esecuzione è stata interrotta per sicurezza.',
  errMeteredNotAccepted:
    'La connessione {provider} è a consumo e non l’hai ancora consentita. Scegli “Usa comunque” nelle impostazioni di connessione per usarla.',
  errNeedsUpdate:
    'Il programma {provider} è troppo vecchio per questa funzione. Aggiornalo e riprova.',
  errHeadlessLimit: 'È stato raggiunto il limite orario delle richieste automatiche.',
  errHeadlessLimitReset:
    'È stato raggiunto il limite orario delle richieste automatiche. Saranno di nuovo possibili alle {time}.',
  connectFreeHint:
    'Non hai un abbonamento? Puoi collegare un’IA gratuita nelle Impostazioni in circa un minuto.',
  actionConnectFree: 'Collega con una chiave API',
  errFreeLimit:
    'La quota gratuita di oggi è esaurita. Riprova domani oppure scegli un’altra IA nelle Impostazioni.',
  errFreeLimitReset: 'La quota gratuita di oggi è esaurita. Potrai usarla di nuovo alle {time}.',
  errFreeTierModel:
    'Questo modello non ha un livello gratuito, quindi una chiave gratuita non può usarlo. Scegli un modello incluso nel livello gratuito (ad esempio un modello Flash) oppure attiva la fatturazione nella console del fornitore.',
  continueWith: 'Continua con {provider}',
  continueMeteredNote:
    'La connessione {provider} non è un abbonamento: continuando paghi a consumo.',
  usageLine: '{percent}% usato · si azzera alle {time}',
  usageWindowFiveHour: 'Limite di 5 ore',
  usageWindowSevenDay: 'Limite di 7 giorni',
  noticeTitle: 'Prima di usare l’IA con il tuo abbonamento',
  noticeSend:
    "Il contenuto del documento e la conversazione vengono inviati ad Anthropic, OpenAI o Google con il tuo account personale. Ogni richiesta porta anche nome, titolo e descrizione di ogni abilità impostata su “Decide l'IA”; vengono inviate anche le abilità in uso e i file delle abilità letti dall’IA.",
  noticeTraining:
    'L’uso di questi contenuti per addestrare l’IA dipende dalle impostazioni del tuo account presso quell’azienda.',
  noticeCodexHistory:
    'Questa app disattiva il salvataggio della cronologia delle conversazioni di Codex, ma Codex può comunque conservare i propri log di diagnostica su questo PC.',
  noticePdfWholeDocument:
    'Nell’editor PDF, la lettura delle pagine con l’IA e la traduzione dei documenti possono inviare le immagini delle pagine e l’intero testo del documento.',
  noticeAck: 'Ho capito',
  codexNotice:
    'Usare un abbonamento Codex all’interno di un’app non è un metodo ufficialmente consigliato da OpenAI.',
  truncatedNotice: 'L’input era troppo lungo, quindi una parte è stata tagliata prima dell’invio.',
  pickerAuto: 'Automatico',
  pickerAutoUsing: 'Automatico · {provider}',
  pickerAutoUsingModel: 'Automatico · {provider} · {model}',
  pickerDefaultModel: 'Modello predefinito',
  pickerDefaultModelNamed: 'Modello predefinito · {model}',
  pickerSubscription: 'Abbonamento',
  pickerPaid: 'A pagamento',
  pickerPaidTitle: 'Addebito a consumo, non coperto da un abbonamento',
  pickerNotConnected: 'Collega l’IA',
  guideQuestion: 'Quale IA usi già?',
  guidePathClaudeTitle: 'Ho un abbonamento Claude a pagamento',
  guidePathClaudeBody:
    'Serve un piano Pro o Max. Con un account Claude gratuito non è possibile collegarsi.',
  guidePathCodexTitle: 'Uso ChatGPT',
  guidePathCodexBody:
    'Accedi al programma Codex di OpenAI con il tuo account ChatGPT. Il piano gratuito consente solo un uso limitato.',
  guidePathFreeTitle: 'Nessuno di questi, per ora',
  guidePathFreeBody:
    'Collega un’IA gratuita in circa un minuto. Finché la usi gratis, ciò che invii può essere usato per migliorare l’IA di quell’azienda.',
  guideBack: 'Scegli un altro modo',
  guideBadgeReady: 'Connesso',
  guideBadgeInstalled: 'Installato',
  guideBadgeCheck: 'Da verificare',
  guideStepsLabel: 'Passaggi di connessione',
  stepInstall: 'Installa il programma',
  stepLogin: 'Accedi',
  stepReady: 'Connesso',
  installReturnNote:
    'Durante il download quella finestra può non mostrare nulla per qualche minuto. Lasciala aperta. Quando l’installazione è finita, torna qui. L’app verifica di nuovo da sola.',
  loginHowNote:
    'Premendo si apre un browser. Accedi con il tuo account {vendor} e premi Consenti: la connessione si completa da sola.',
  signingInStalledNote:
    'Se nel browser non si è aperta nessuna pagina di accesso, apri la finestra di accesso con il pulsante qui sotto. Se stai ancora effettuando l’accesso nel browser, completalo lì: il pulsante interrompe quell’accesso e ricomincia da capo.',
  actionLoginWindowOpen: 'Apri la finestra di accesso',
  loginUnfinishedNote:
    "L'accesso non è terminato. Se il browser mostra un codice, va incollato nella finestra di accesso: aprila e accedi di nuovo lì. Un codice mostrato prima non è più valido.",
  loginWindowTitle: 'Accesso a {provider}',
  loginWindowIntro:
    'Questa è la finestra di accesso del programma {provider}. Il testo in inglese qui sotto viene dal programma {provider}.',
  loginWindowStepBrowser:
    'Quando nel browser si apre la pagina di accesso di {vendor}, accedi e consenti l’accesso. Poi questa finestra si chiude da sola.',
  loginWindowStepAddress:
    'Se non si è aperto nessun browser, seleziona l’indirizzo qui sotto che inizia con https:// trascinandoci sopra il mouse, poi fai clic con il tasto destro per copiarlo. Incollalo nella barra degli indirizzi del browser per aprire la pagina di accesso.',
  loginWindowStepCode:
    'Se dopo l’accesso il browser mostra un codice, copia il codice intero (usa il suo pulsante di copia, se c’è). Fai clic una volta con il tasto destro dentro questa finestra per incollarlo, poi premi Invio. È normale che il codice incollato non compaia.',
  loginWindowStepInvalid:
    'Se compare "Invalid code", il codice non è stato copiato per intero. Lascia aperta questa finestra, copia di nuovo il codice e incollalo.',
  loginWindowClosing:
    'L’accesso non è stato completato. Dopo aver letto i messaggi qui sopra, premi Invio per chiudere questa finestra. Per riprovare, premi di nuovo il pulsante di accesso.',
  actionCancelLogin: 'Annulla l’accesso',
  actionUpdate: 'Aggiorna',
  updateNote:
    'Premendo, l’aggiornamento ufficiale di {vendor} viene eseguito in una nuova finestra. Quando lì è finito, torna qui.',
  guideInfoHint:
    'Ancora niente? Copia i dati di connessione e inviali a chi ti sta aiutando. Non contengono account né percorsi di file.',
  actionCopyInfo: 'Copia i dati per l’assistenza',
  copyInfoDone: 'Copiato',
  actionConnectHelp: 'Guarda ogni passaggio sullo schermo (pagina in coreano)',
  guidePathChatGptBody:
    'Accedi con il tuo account ChatGPT e usa il tuo piano. Non c’è nulla da installare. Il piano gratuito consente solo un uso limitato.',
  guideUseCodex: 'Usi già il programma Codex su questo PC? Collegati con Codex',
  guideUseDirect: 'Collegati direttamente nell’app, senza Codex',
  chatgptLoginNote:
    'Nel browser si apre una pagina di accesso a ChatGPT. Accedi e consenti a questa app di usare il tuo piano ChatGPT; la connessione si completa da sola.',
  chatgptLoginUnfinishedNote:
    'L’accesso non è terminato. Premi di nuovo per ricominciare. Per collegarti devi consentire l’uso del tuo piano ChatGPT.',
  chatgptLoginNoPlanNote:
    'Hai effettuato l’accesso a ChatGPT, ma questa app non ha ricevuto il permesso di usare il tuo piano. Premi di nuovo e consenti l’uso del piano nella pagina di autorizzazione. Se l’hai già consentito, forse OpenAI non offre questo uso per il tuo account (per esempio uno gestito da un’azienda o da una scuola) o per il tuo piano. In quel caso puoi collegarti con il programma Codex.',
  chatgptLoginDeniedNote:
    'Hai effettuato l’accesso nel browser, ma OpenAI non ha accettato questo collegamento, oppure non è stato possibile verificarne la risposta. Controlla che data e ora di questo PC siano corrette, poi premi di nuovo per ricominciare.',
  chatgptLoginNetworkNote:
    'Non è stato possibile completare l’accesso: OpenAI non era raggiungibile oppure non si è aperto alcun browser. Controlla la connessione a Internet (compresi rete aziendale, VPN o proxy), poi premi di nuovo.',
  chatgptLoginWorkspacePolicyNote:
    'Questo account ChatGPT appartiene a uno spazio di lavoro gestito da un’azienda o una scuola e OpenAI non consente alle app di usare il piano ChatGPT di uno spazio di lavoro. L’amministratore dello spazio di lavoro non ha un’impostazione per consentire questa app, quindi accedere di nuovo non servirà. Accedi con un account ChatGPT personale (Go, Plus o Pro) oppure collegati dalla scheda Codex.',
  chatgptLoginNotAllowedNote:
    'Non hai consentito a questa app di usare il tuo piano ChatGPT, oppure il browser è tornato dall’accesso con un errore. Premi di nuovo, accedi e consenti nella pagina di autorizzazione.',
  chatgptSigningInNote:
    'Accedi con il tuo account ChatGPT nel browser che si è aperto e consenti a questa app di usare il tuo piano. La connessione si completa da sola.',
  chatgptPlanNote:
    'L’IA di questa app funziona con il tuo piano ChatGPT. Scollegandoti la interrompi solo per questa app; gli altri programmi su questo PC restano connessi.',
  actionContinueWithChatGpt: 'Continua con ChatGPT',
  actionManageUsage: 'Gestisci utilizzo',
  browserPageDoneTitle: "Si sta completando nell'app",
  browserPageDoneBody:
    "Chiudi questa scheda e torna all'app. L'app completa la connessione e ti mostra il risultato.",
  browserPageFailedTitle: 'Connessione non riuscita',
  browserPageFailedBody: "Torna all'app e riprova.",
  cardOff: 'Disattivato in questa app',
  offNote:
    'Questa app non avvia il programma {provider} e non ne controlla lo stato. L’accesso di {provider} su questo PC e il suo uso nel terminale restano invariati.',
  offElsewhereNote: 'Puoi riattivarlo da Impostazioni → IA.',
  offSwitchNote:
    '“Non usare in questa app” mantiene l’accesso di {provider} su questo PC e ferma solo questa app. Esci vale per tutto il PC.',
  actionTurnOff: 'Non usare in questa app',
  actionTurnOn: 'Usa di nuovo',
  connectOffTitle: '{provider} è disattivato in questa app',
  connectOffBody:
    'Premi “Usa di nuovo” sulla scheda {provider} in Impostazioni → IA, oppure scegli un’altra IA.',
  errOffInApp:
    '{provider} è disattivato in questa app, quindi non è stato eseguito nulla. Puoi riattivarlo da Impostazioni → IA.',
  guideBadgeOff: 'Disattivato',
  guidePathAntigravityTitle: 'Uso Google Antigravity',
  guidePathAntigravityBody:
    'Accedi al programma Antigravity di Google con il tuo account Google per usare il tuo piano Google AI.',
  antigravityCardNote:
    'Funziona nel pannello IA e in modalità Agente tramite il protocollo ufficiale ACP di Antigravity CLI. In base ai termini di Google, dipendenti e collaboratori di Google possono vedere i contenuti scambiati, che possono essere usati per migliorare i prodotti Google: non inviare materiale riservato. L’uso per il miglioramento si imposta nelle impostazioni di Antigravity. Solo dai 18 anni in su. Dall’app non vengono spesi crediti IA una volta raggiunto il limite del piano.',
  copilotCardNote:
    'Questa connessione è in prova. «Automatico» non la sceglie: selezionala tu per usarla. Funziona solo nel pannello IA. Ogni richiesta consuma i crediti IA del tuo piano Copilot e un piano gratuito può raggiungere presto il limite. Con i piani individuali, ciò che scambi può essere usato per addestrare modelli, a meno che tu non lo disattivi nelle impostazioni di GitHub: non inviare materiale riservato. Se hai effettuato l’accesso a GitHub CLI, viene usato quell’accesso. I documenti di Google Drive non vengono inviati tramite questa connessione.',
  errChatOnly:
    'La connessione {provider} funziona solo nella chat IA. Per questa attività scegli un’altra IA in Impostazioni → IA.',
  freeSolarDesc:
    "Fino a 100 conversazioni gratuite al giorno, senza accesso né chiave API. Un’attività lunga può contare come più conversazioni. Viene usato solo mentre è attivo, e nessun'altra IA passa a esso da sola.",
  freeSolarTurnOn: 'Attiva',
  freeSolarTurnOff: 'Disattiva',
  freeSolarOn: 'Attivo',
  freeSolarOff: 'Disattivo',
  freeSolarStarting: 'Avvio…',
  freeSolarQuota:
    'Conversazioni gratuite rimaste oggi: {remaining}/{limit} (azzeramento a mezzanotte, ora coreana)',
  freeSolarPrivacy:
    "Mentre è attivo, la conversazione e il token di uso gratuito di questa installazione vengono inviati al servizio Solar Free. Il servizio ricava paese e rete dall'indirizzo di connessione. Senza il consenso facoltativo, le conversazioni non vengono salvate.",
  errSolarDaily:
    'Le conversazioni gratuite di oggi sono esaurite. Si azzerano a mezzanotte, ora coreana.',
  errSolarDailyReset:
    'Le conversazioni gratuite di oggi sono esaurite. Potrai usarlo di nuovo alle {time}.',
  errSolarNetworkDaily:
    "L'uso gratuito di questa rete per oggi è esaurito. Usa un'altra rete o riprova dopo mezzanotte, ora coreana.",
  errSolarMonth:
    'La quota di Solar Free di questo mese è esaurita. Potrai usarlo di nuovo il mese prossimo.',
  errSolarShared:
    "L'uso gratuito è limitato su questa rete perché oggi è stato usato da più reti. Continua a funzionare sulle reti già usate oggi.",
  errSolarTooNew: "L'uso gratuito è limitato per un po'. Riprova tra qualche ora.",
  errSolarRevoked:
    'Il permesso di uso gratuito è stato revocato. Riattiva Solar Free in Impostazioni → IA.',
  errSolarRegion: "Al momento non è possibile avviare Solar Free dall'estero. Riprova più tardi.",
  errSolarNetwork: 'Solar Free non può essere usato su questa rete (cloud o hosting).',
  errSolarInstallLimit:
    "Troppe installazioni su questa rete hanno avviato l'uso gratuito. Riprova domani.",
  errSolarPaused: "Solar Free è in pausa. Verrà ricontrollato al prossimo avvio dell'app.",
  errSolarInstallsPaused: 'Al momento non è possibile avviare Solar Free. Riprova più tardi.',
  errSolarTooLarge: 'Il contenuto è troppo lungo. Accorcia la conversazione e riprova.',
  errSolarRejected:
    'Impossibile elaborare la richiesta. Accorcia il contenuto o togli le immagini e riprova.',
  errSolarFailed: 'Impossibile elaborare la richiesta.',
  errSolarUnavailable: 'Si è verificato un errore temporaneo. Riprova tra poco.',
  errSolarUnreachable: 'Impossibile raggiungere Solar Free. Controlla la connessione a Internet.',
  errSolarOffTopic:
    'Solar Free serve solo per lavorare sui documenti in questa app. Se la richiesta riguardava il documento, aggiungi “in questo documento” e inviala di nuovo.',
  connectFreeSolarTitle: 'Solar Free è disattivato',
  connectFreeSolarBody:
    "Attiva Solar Free in Impostazioni → IA per usarlo subito, senza accesso. Puoi anche scegliere un'altra IA.",
  freeSolarQuotaLine: 'Oggi restano {remaining} conversazioni gratuite su {limit}',
  freeSolarQuotaTip: 'Oggi restano {remaining} conversazioni gratuite',
  freeSolarStatusOn: 'Connesso',
  freeSolarStatusInUse: 'Connesso · in uso',
  freeSolarStatusOff: 'Non connesso',
  freeSolarBadgeFree: 'Gratis',
  freeSolarBadgeKey: 'Chiave propria',
  freeSolarKeyOpen: 'Usa la mia chiave Upstage',
  freeSolarKeyTitle: 'Chiave API Upstage',
  freeSolarKeyMake: 'Crea una chiave',
  freeSolarKeyConnect: 'Connetti',
  freeSolarKeyCost: 'Con la tua chiave Upstage, il costo va sul tuo account Upstage.',
  freeSolarKeyInUse:
    'La tua chiave Upstage · nessun limite giornaliero, addebitato sul tuo account Upstage',
  freeSolarKeyDisconnect: 'Scollega chiave',
  freeSolarKeyInvalid:
    'Questa chiave non può essere usata. Controlla di aver copiato tutta la chiave.',
  freeSolarKeyNetwork:
    'Impossibile verificare la chiave. Controlla la connessione a Internet e premi di nuovo.',
  freeSolarOtherAi: 'Altre impostazioni IA',
  freeSolarExhausted:
    'Le {limit} conversazioni di Solar Free di oggi sono esaurite. Potrai usarlo gratis di nuovo dalle {time}.',
  freeSolarStartTitle: 'Inizia con Solar Free',
  freeSolarStartBody:
    "Senza chiave né registrazione, fino a 100 conversazioni gratuite al giorno. Un’attività lunga può contare come più conversazioni. Ciò che invii all'IA va a Upstage; senza il consenso facoltativo, le conversazioni non vengono salvate.",
  guideOtherFreeTitle: "Connetti un'altra IA gratuita",
  guideOtherFreeBody: 'Connetti OpenRouter o Google Gemini.',
  freeSolarSectionTitle: 'Usa gratis',
  freeSolarSectionBody:
    "Anche senza abbonamento puoi connettere un'IA gratuita e usarla subito. C'è un limite giornaliero.",
  freeSolarProvidedBy: 'IA gratuita offerta da Upstage',
  freeSolarOfferTitle: 'Inviarlo ora con Solar Free?',
  freeSolarOfferBody:
    'Gratis fino a 100 conversazioni al giorno, senza accesso. Un’attività lunga può contare come più conversazioni. Ciò che invii va a Upstage; senza il consenso facoltativo, le conversazioni non vengono salvate.',
  freeSolarOfferSend: 'Invia con Solar Free',
  freeSolarOfferOther: "Collega un'altra IA",
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Raccolta da: Upstage',
  freeSolarNoticeLead:
    'Per fornire Solar Free, le seguenti informazioni vengono raccolte automaticamente, indipendentemente dal tuo consenso.',
  freeSolarNoticeItems:
    "Dati: informazioni di connessione (IP), token di installazione dell'app, registri di utilizzo del servizio\nFinalità: autenticazione di Solar Free, gestione del limite di utilizzo, prevenzione degli abusi\nPeriodo di conservazione: 1 anno",
  freeSolarPrivacyPolicy: 'Informativa sulla privacy',
  freeSolarDataLead:
    'Le tue conversazioni vengono salvate solo se acconsenti a entrambe le voci qui sotto. Altrimenti vengono usate solo per generare le risposte e non vengono salvate.',
  freeSolarDataAll: 'Accetta tutte le voci facoltative',
  freeSolarDataUse: "[Facoltativo] 1. Consenso all'uso delle conversazioni",
  freeSolarDataUseDetail:
    "Le tue conversazioni (richieste e risposte) vengono salvate e usate per la diagnosi del servizio, la valutazione dei modelli e l'addestramento dei modelli.\nPeriodo di conservazione: 1 anno\nI modelli addestrati con esse non vengono eliminati.\nPuoi rifiutare il consenso; il rifiuto non limita l'uso di Solar Free.",
  freeSolarDataUseTerms: 'Termini di servizio, articolo 22',
  freeSolarDataPersonal: "[Facoltativo] 2. Consenso alla raccolta e all'uso dei dati personali",
  freeSolarDataPersonalDetail:
    "Dati: i dati personali contenuti nelle tue conversazioni\nFinalità: diagnosi del servizio, valutazione dei modelli, addestramento dei modelli\nI dati personali come numeri di telefono e indirizzi email vengono oscurati prima del salvataggio.\nPeriodo di conservazione: 1 anno\nPuoi rifiutare il consenso; il rifiuto non limita l'uso di Solar Free.",
  freeSolarDataDetails: 'Dettagli',
  freeSolarDataWithdraw:
    'Puoi disattivarlo in qualsiasi momento nelle Impostazioni. Da quel momento non viene salvato più nulla e i dati originali salvati vengono eliminati dopo 5 giorni.',
  freeSolarDataNoDrive:
    'Finché il consenso è attivo, i file di Google Drive non vengono inviati a Solar Free.',
  freeSolarDataAgreedOn: 'Accettato il {date}',
  freeSolarDataWithdrawn:
    'Da ora non viene salvato più nulla. I dati originali salvati verranno eliminati tra 5 giorni.',
  freeSolarMinAge:
    'Solar Free è riservato a chi ha almeno 14 anni. Sotto i 14 anni serve il consenso di un rappresentante legale.',
  freeSolarTermsName: 'i termini di servizio di Upstage',
  freeSolarTermsPress: 'Premendo [{button}] accetti {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
