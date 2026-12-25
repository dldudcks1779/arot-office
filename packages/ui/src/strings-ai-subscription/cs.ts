import type { zh } from './zh'

export const cs = {
  aiAssistant: 'Asistent AI',
  cardChecking: 'Probíhá kontrola…',
  cardNotInstalled: 'Není nainstalováno',
  cardSignedOut: 'Nepřihlášeno',
  cardSigningIn: 'Probíhá přihlášení…',
  cardReady: 'Připojeno',
  cardReadyPlan: 'Připojeno · {plan}',
  cardMetered: 'Přihlášeno, ale ne přes předplatné',
  cardMeteredAccepted: 'Používá se · účtováno podle spotřeby',
  cardError: 'Připojení se nepodařilo ověřit',
  cardErrNeedsUpdate:
    'Program {provider} v tomto počítači je příliš starý. Aktualizujte ho a zkontrolujte znovu.',
  cardErrNeedsUpdateVersion:
    'Program {provider} v tomto počítači ({version}) je příliš starý; je potřeba verze {minimum} nebo novější. Spusťte v terminálu {command} a zkontrolujte znovu.',
  cardErrNeedsUpdatePath: 'Soubor, který tato aplikace spouští:',
  cardErrNeedsUpdateWindows:
    'Aktualizace programu {provider} ve WSL (Ubuntu) nebo v jiné složce tento soubor nezmění. Spusťte {command} ve Windows PowerShellu.',
  claudeDesktopNote:
    'Desktopová aplikace Claude není Claude Code, který tato aplikace spouští. Claude Code je samostatný program pro terminál, takže instalace ani aktualizace desktopové aplikace ho nezmění.',
  cardErrTimeout: 'Program {provider} neodpověděl včas. Zkontrolujte to za chvíli znovu.',
  cardErrFailed: 'Při kontrole {provider} došlo k potížím. Zkontrolujte to znovu.',
  actionInstall: 'Nainstalovat',
  actionLogin: 'Přihlásit se',
  actionLoginWindow: 'Prohlížeč se neotevřel?',
  actionLoginWithCode: 'Zobrazuje prohlížeč kód?',
  actionLoginBrowser: 'Přihlásit se v prohlížeči',
  actionRecheck: 'Zkontrolovat znovu',
  actionAcceptMetered: 'Přesto použít',
  actionInstallHelp: 'Oficiální návod k instalaci',
  actionOpenSettings: 'Otevřít nastavení',
  actionDismiss: 'Zavřít',
  actionSwitchAccount: 'Přihlásit se jiným účtem',
  actionLogout: 'Odhlásit se',
  installNote: 'Oficiální instalační příkaz společnosti {vendor} se spustí v novém okně terminálu.',
  loginNote: 'Přihlašovací stránka, která se otevře, patří společnosti {vendor}.',
  signingInBrowserNote:
    'V otevřeném prohlížeči se přihlaste ke svému účtu {vendor} a povolte přístup. Po dokončení se připojení vytvoří samo.',
  signingInWindowNote:
    'Postupujte podle návodu v horní části právě otevřeného přihlašovacího okna. Přihlaste se na nově otevřené přihlašovací stránce {vendor} v prohlížeči: okno se pak samo zavře a připojení se vytvoří. Přihlašovací stránka otevřená dříve už nefunguje; zavřete ji.',
  meteredWarning: 'Toto není předplatné: platíte podle skutečné spotřeby.',
  meteredMeaning:
    'Toto přihlášení používá klíč API nebo účet s platbou podle spotřeby, případně se jeho typ nepodařilo zjistit. Volbou „Přesto použít“ poběží AI přes toto připojení a každý požadavek se naúčtuje tomuto účtu.',
  connectTitle: 'Začněte připojením AI',
  connectBody:
    'AI běží na předplatném Claude, ChatGPT nebo Google Antigravity, které už máte. Klíč API není potřeba.',
  connectProviderTitle: 'Připojení {provider} teď nelze použít',
  connectRequestHeld:
    'Požadavek se odešle, jakmile bude připojení fungovat. Pokud text změníte, automaticky se neodešle.',
  connectKeyBody:
    'Nastavení poskytovatele {provider} není dokončeno. Dokončete ho v Nastavení, nebo zvolte jinou AI.',
  errNotConnected:
    'Není připojena žádná AI. Nejprve připojte předplatné Claude, ChatGPT, Codex nebo Antigravity, případně bezplatnou AI.',
  errNotInstalled: 'Program {provider} nebyl na tomto počítači nalezen.',
  errSignedOut: 'Přihlášení k {provider} vypršelo. Přihlaste se znovu a pokračujte.',
  errRateLimit: 'Limit předplatného {provider} je vyčerpán.',
  errRateLimitReset: 'Limit předplatného {provider} je vyčerpán. Obnoví se v {time}.',
  errChatGptAppLimit:
    'Tato aplikace vyčerpala využití ChatGPT, které může čerpat. Může jít o limit celého tarifu, nebo o limit nastavený pro tuto aplikaci. Zkontrolujte Nastavení → Využití v ChatGPT.',
  errUnsafeTools:
    'Program {provider} se spustil se zapnutými vlastními nástroji, proto byl běh z bezpečnostních důvodů zastaven.',
  errMeteredNotAccepted:
    'Připojení {provider} se účtuje podle spotřeby a zatím jste ho nepovolili. Chcete-li ho používat, zvolte v nastavení připojení „Přesto použít“.',
  errNeedsUpdate:
    'Program {provider} je pro tuto funkci příliš starý. Aktualizujte ho a zkuste to znovu.',
  errHeadlessLimit: 'Byl dosažen hodinový limit automatických požadavků.',
  errHeadlessLimitReset:
    'Byl dosažen hodinový limit automatických požadavků. Znovu budou možné v {time}.',
  connectFreeHint: 'Nemáte předplatné? V Nastavení můžete bezplatnou AI připojit zhruba za minutu.',
  actionConnectFree: 'Připojit pomocí klíče API',
  errFreeLimit:
    'Dnešní bezplatný limit je vyčerpán. Zkuste to zítra, nebo v Nastavení zvolte jinou AI.',
  errFreeLimitReset: 'Dnešní bezplatný limit je vyčerpán. Znovu ho můžete použít v {time}.',
  errFreeTierModel:
    'Tento model nemá bezplatnou úroveň, takže ho bezplatný klíč nemůže používat. Vyberte model z bezplatné úrovně (třeba model Flash), nebo zapněte fakturaci v konzoli poskytovatele.',
  continueWith: 'Pokračovat s {provider}',
  continueMeteredNote:
    'Připojení {provider} není předplatné: pokračování se účtuje podle spotřeby.',
  usageLine: 'Využito {percent} % · obnoví se v {time}',
  usageWindowFiveHour: '5hodinový limit',
  usageWindowSevenDay: '7denní limit',
  noticeTitle: 'Než začnete AI používat s předplatným',
  noticeSend:
    'Obsah dokumentu a konverzace se odesílají společnosti Anthropic, OpenAI nebo Google pod vaším vlastním účtem. Každý požadavek nese také název, nadpis a popis každé dovednosti s nastavením „Rozhoduje AI“; odesílají se také použité dovednosti a soubory dovedností, které AI přečte.',
  noticeTraining:
    'Zda se tento obsah použije k trénování AI, určuje nastavení vašeho účtu u dané společnosti.',
  noticeCodexHistory:
    'Tato aplikace vypíná ukládání historie konverzací v Codexu, Codex však může v tomto počítači dál uchovávat vlastní diagnostické protokoly.',
  noticePdfWholeDocument:
    'V editoru PDF mohou čtení stránek pomocí AI a překlad dokumentu odesílat obrázky stránek a celý text dokumentu.',
  noticeAck: 'Rozumím',
  codexNotice:
    'Používání předplatného Codex uvnitř aplikace není způsob, který OpenAI oficiálně doporučuje.',
  truncatedNotice: 'Vstup byl příliš dlouhý, proto byla jeho část před odesláním oříznuta.',
  pickerAuto: 'Automaticky',
  pickerAutoUsing: 'Automaticky · {provider}',
  pickerAutoUsingModel: 'Automaticky · {provider} · {model}',
  pickerDefaultModel: 'Výchozí model',
  pickerDefaultModelNamed: 'Výchozí model · {model}',
  pickerSubscription: 'Předplatné',
  pickerPaid: 'Placené',
  pickerPaidTitle: 'Účtováno podle spotřeby, nekryje to předplatné',
  pickerNotConnected: 'Připojit AI',
  guideQuestion: 'Jakou AI už používáte?',
  guidePathClaudeTitle: 'Mám placené předplatné Claude',
  guidePathClaudeBody: 'Je potřeba tarif Pro nebo Max. Bezplatný účet Claude se připojit nedá.',
  guidePathCodexTitle: 'Používám ChatGPT',
  guidePathCodexBody:
    'Přihlaste se účtem ChatGPT do programu Codex společnosti OpenAI. Bezplatný tarif umožňuje jen malé využití.',
  guidePathFreeTitle: 'Zatím žádnou',
  guidePathFreeBody:
    'Bezplatnou AI připojíte zhruba za minutu. Dokud ji používáte zdarma, může společnost odeslaný obsah využít ke zlepšení své AI.',
  guideBack: 'Zvolit jiný způsob',
  guideBadgeReady: 'Připojeno',
  guideBadgeInstalled: 'Nainstalováno',
  guideBadgeCheck: 'Ke kontrole',
  guideStepsLabel: 'Kroky připojení',
  stepInstall: 'Instalace programu',
  stepLogin: 'Přihlášení',
  stepReady: 'Připojeno',
  installReturnNote:
    'Během stahování může okno několik minut nic nezobrazovat. Nechte ho otevřené. Až instalace skončí, vraťte se sem. Aplikace to sama zkontroluje znovu.',
  loginHowNote:
    'Po kliknutí se otevře prohlížeč. Přihlaste se účtem {vendor} a klikněte na Povolit; připojení se dokončí samo.',
  signingInStalledNote:
    'Pokud se v prohlížeči neotevřela přihlašovací stránka, otevřete přihlašovací okno tlačítkem níže. Pokud se v prohlížeči ještě přihlašujete, dokončete přihlášení tam a tlačítko nepoužívejte: zastaví rozpracované přihlášení a začne znovu od začátku.',
  actionLoginWindowOpen: 'Otevřít přihlašovací okno',
  loginUnfinishedNote:
    'Přihlášení se nedokončilo. Pokud prohlížeč zobrazuje kód, je nutné jej vložit do přihlašovacího okna: otevřete okno a přihlaste se tam znovu. Dříve zobrazený kód už neplatí.',
  loginWindowTitle: 'Přihlášení k {provider}',
  loginWindowIntro:
    'Toto je přihlašovací okno programu {provider}. Anglický text níže vypisuje program {provider}.',
  loginWindowStepBrowser:
    'Až se v prohlížeči otevře přihlašovací stránka {vendor}, přihlaste se a povolte přístup. Toto okno se pak samo zavře.',
  loginWindowStepAddress:
    'Pokud se prohlížeč neotevřel, označte myší adresu níže, která začíná na https://, a zkopírujte ji kliknutím pravým tlačítkem myši. Vložte ji do adresního řádku prohlížeče a otevře se přihlašovací stránka.',
  loginWindowStepCode:
    'Pokud prohlížeč po přihlášení zobrazí kód, zkopírujte celý kód (pokud je u něj tlačítko pro kopírování, použijte ho). Vložte ho do tohoto okna jedním kliknutím pravým tlačítkem myši a stiskněte Enter. Je normální, že se vložený kód nezobrazí.',
  loginWindowStepInvalid:
    'Pokud se zobrazí "Invalid code", kód se nezkopíroval celý. Okno nezavírejte, zkopírujte kód znovu a vložte ho.',
  loginWindowClosing:
    'Přihlášení nebylo dokončeno. Až si přečtete zprávy výše, stiskněte Enter a toto okno se zavře. Chcete-li to zkusit znovu, stiskněte znovu tlačítko pro přihlášení.',
  actionCancelLogin: 'Zrušit přihlášení',
  actionUpdate: 'Aktualizovat',
  updateNote:
    'Po kliknutí se v novém okně spustí oficiální aktualizace společnosti {vendor}. Až tam skončí, vraťte se sem.',
  guideInfoHint:
    'Pořád to nejde? Zkopírujte informace o připojení a pošlete je tomu, kdo vám pomáhá. Neobsahují účet ani cesty k souborům.',
  actionCopyInfo: 'Kopírovat informace pro pomoc',
  copyInfoDone: 'Zkopírováno',
  actionConnectHelp: 'Zobrazit každý krok na obrazovce (stránka v korejštině)',
  guidePathChatGptBody:
    'Přihlaste se účtem ChatGPT a používejte svůj tarif. Nic není třeba instalovat. Bezplatný tarif umožňuje jen malé využití.',
  guideUseCodex: 'Už na tomto počítači používáte program Codex? Připojit přes Codex',
  guideUseDirect: 'Připojit přímo v aplikaci, bez programu Codex',
  chatgptLoginNote:
    'V prohlížeči se otevře přihlašovací stránka ChatGPT. Přihlaste se a povolte této aplikaci používat váš tarif ChatGPT; připojení se pak dokončí samo.',
  chatgptLoginUnfinishedNote:
    'Přihlášení se nedokončilo. Stiskněte tlačítko znovu a začněte od začátku. K připojení je nutné povolit používání vašeho tarifu ChatGPT.',
  chatgptLoginNoPlanNote:
    'Přihlášení do ChatGPT proběhlo, ale tato aplikace nedostala povolení používat váš tarif. Stiskněte tlačítko znovu a na stránce souhlasu povolte používání tarifu. Pokud jste ho už povolili, OpenAI možná toto používání pro váš účet (například spravovaný firmou nebo školou) nebo tarif nenabízí. Pak se můžete připojit přes program Codex.',
  chatgptLoginDeniedNote:
    'V prohlížeči jste se přihlásili, ale OpenAI toto připojení nepřijalo, nebo se jeho odpověď nepodařilo ověřit. Zkontrolujte, že datum a čas na tomto počítači jsou správně, a stiskněte tlačítko znovu, abyste začali od začátku.',
  chatgptLoginNetworkNote:
    'Přihlášení se nepodařilo dokončit: OpenAI nebylo dostupné, nebo se neotevřel prohlížeč. Zkontrolujte připojení k internetu (včetně firemní sítě, VPN nebo proxy) a stiskněte tlačítko znovu.',
  chatgptLoginWorkspacePolicyNote:
    'Tento účet ChatGPT patří do pracovního prostoru spravovaného firmou nebo školou a OpenAI nedovoluje aplikacím používat tarif ChatGPT pracovního prostoru. Správce pracovního prostoru nemá žádné nastavení, kterým by tuto aplikaci povolil, takže nové přihlášení nepomůže. Přihlaste se osobním účtem ChatGPT (Go, Plus nebo Pro) nebo se připojte přes kartu Codex.',
  chatgptLoginNotAllowedNote:
    'Této aplikaci jste nepovolili používat váš tarif ChatGPT, nebo se prohlížeč vrátil z přihlášení s chybou. Stiskněte tlačítko znovu, přihlaste se a na stránce souhlasu to povolte.',
  chatgptSigningInNote:
    'V otevřeném prohlížeči se přihlaste účtem ChatGPT a povolte této aplikaci používat váš tarif. Připojení se dokončí samo.',
  chatgptPlanNote:
    'AI v této aplikaci běží v rámci vašeho tarifu ChatGPT. Odpojení platí jen pro tuto aplikaci; ostatní programy na tomto počítači zůstanou přihlášené.',
  actionContinueWithChatGpt: 'Pokračovat s ChatGPT',
  actionManageUsage: 'Spravovat využití',
  browserPageDoneTitle: 'Dokončování v aplikaci',
  browserPageDoneBody:
    'Zavřete tuto kartu a vraťte se do aplikace. Aplikace připojení dokončí a ukáže vám výsledek.',
  browserPageFailedTitle: 'Připojení se nezdařilo',
  browserPageFailedBody: 'Vraťte se do aplikace a zkuste to znovu.',
  cardOff: 'V této aplikaci vypnuto',
  offNote:
    'Tato aplikace program {provider} nespouští ani nezjišťuje jeho stav. Přihlášení {provider} v tomto počítači a jeho používání v terminálu zůstávají beze změny.',
  offElsewhereNote: 'Znovu ho můžete zapnout v Nastavení → AI.',
  offSwitchNote:
    '„Nepoužívat v této aplikaci“ ponechá přihlášení {provider} v tomto počítači a zastaví jen tuto aplikaci. Odhlášení platí pro celý počítač.',
  actionTurnOff: 'Nepoužívat v této aplikaci',
  actionTurnOn: 'Znovu používat',
  connectOffTitle: '{provider} je v této aplikaci vypnutý',
  connectOffBody:
    'Klikněte na „Znovu používat“ na kartě {provider} v Nastavení → AI, nebo zvolte jinou AI.',
  errOffInApp:
    '{provider} je v této aplikaci vypnutý, proto se nic nespustilo. Znovu ho můžete zapnout v Nastavení → AI.',
  guideBadgeOff: 'Vypnuto',
  guidePathAntigravityTitle: 'Používám Google Antigravity',
  guidePathAntigravityBody:
    'Přihlaste se účtem Google do programu Antigravity od Googlu a využívejte svůj tarif Google AI.',
  antigravityCardNote:
    'Běží v panelu AI a v režimu Agenta přes oficiální protokol ACP nástroje Antigravity CLI. Podle podmínek Google mohou zaměstnanci a dodavatelé Google vidět vyměňovaný obsah a ten může sloužit ke zlepšování produktů Google, proto neposílejte důvěrné materiály. Zda se použije ke zlepšování, určíte v nastavení Antigravity. Jen pro osoby od 18 let. Při spuštění z této aplikace se po vyčerpání limitu tarifu nečerpají AI kredity.',
  copilotCardNote:
    'Toto připojení je zkušební. Volba „Automaticky“ ho nevybírá, chcete-li ho používat, vyberte ho sami. Funguje jen v panelu AI. Každý požadavek čerpá kredity AI vašeho tarifu Copilot a bezplatný tarif může rychle narazit na limit. U individuálních tarifů se vyměňovaný obsah může používat k trénování modelů, pokud to v nastavení GitHubu nevypnete, proto neposílejte důvěrné materiály. Jste-li přihlášeni v GitHub CLI, použije se toto přihlášení. Dokumenty z Disku Google se tímto připojením neodesílají.',
  errChatOnly:
    'Připojení {provider} funguje jen v chatu s AI. Pro tento úkol zvolte jinou AI v Nastavení → AI.',
  freeSolarDesc:
    'Až 100 konverzací zdarma denně, bez přihlášení a bez klíče API. Dlouhý úkol se může počítat jako několik konverzací. Používá se jen, když je zapnutý, a žádná jiná AI na něj sama nepřepne.',
  freeSolarTurnOn: 'Zapnout',
  freeSolarTurnOff: 'Vypnout',
  freeSolarOn: 'Zapnuto',
  freeSolarOff: 'Vypnuto',
  freeSolarStarting: 'Spouštění…',
  freeSolarQuota:
    'Zbývající konverzace zdarma dnes: {remaining}/{limit} (obnova o půlnoci korejského času)',
  freeSolarPrivacy:
    'Když je zapnutý, konverzace a token bezplatného použití této instalace se odesílají službě Solar Free. Služba určuje zemi a síť podle adresy připojení. Bez volitelného souhlasu se konverzace neukládají.',
  errSolarDaily: 'Dnešní konverzace zdarma jsou vyčerpány. Obnoví se o půlnoci korejského času.',
  errSolarDailyReset: 'Dnešní konverzace zdarma jsou vyčerpány. Znovu je můžete použít od {time}.',
  errSolarNetworkDaily:
    'Bezplatné použití této sítě je pro dnešek vyčerpáno. Použijte jinou síť, nebo to zkuste znovu po půlnoci korejského času.',
  errSolarMonth: 'Měsíční limit Solar Free je vyčerpán. Znovu ho můžete použít příští měsíc.',
  errSolarShared:
    'Bezplatné použití je v této síti omezeno, protože dnes probíhalo z více sítí. V sítích, které jste dnes už použili, funguje dál.',
  errSolarTooNew: 'Bezplatné použití je na chvíli omezeno. Zkuste to znovu za několik hodin.',
  errSolarRevoked:
    'Oprávnění k bezplatnému použití bylo odebráno. Znovu zapněte Solar Free v Nastavení → AI.',
  errSolarRegion: 'Solar Free teď nelze nově spustit ze zahraničí. Zkuste to později.',
  errSolarNetwork: 'V této síti (cloud nebo hosting) nelze Solar Free používat.',
  errSolarInstallLimit:
    'V této síti zahájilo bezplatné použití příliš mnoho instalací. Zkuste to zítra.',
  errSolarPaused: 'Solar Free je pozastaven. Při dalším spuštění aplikace se to znovu ověří.',
  errSolarInstallsPaused: 'Solar Free teď nelze spustit. Zkuste to později.',
  errSolarTooLarge: 'Obsah je příliš dlouhý. Zkraťte konverzaci a zkuste to znovu.',
  errSolarRejected:
    'Požadavek nelze zpracovat. Zkraťte obsah nebo vynechte obrázky a zkuste to znovu.',
  errSolarFailed: 'Požadavek nelze zpracovat.',
  errSolarUnavailable: 'Došlo k dočasné chybě. Zkuste to za chvíli.',
  errSolarUnreachable:
    'Službu Solar Free se nepodařilo zastihnout. Zkontrolujte připojení k internetu.',
  errSolarOffTopic:
    'Solar Free slouží jen k práci s dokumenty v této aplikaci. Pokud se váš požadavek týkal dokumentu, doplňte do něj „v tomto dokumentu“ a pošlete ho znovu.',
  connectFreeSolarTitle: 'Solar Free je vypnutý',
  connectFreeSolarBody:
    'Zapněte Solar Free v Nastavení → AI a hned ho používejte bez přihlášení. Můžete také zvolit jinou AI.',
  freeSolarQuotaLine: 'Dnes zbývá {remaining} z {limit} konverzací zdarma',
  freeSolarQuotaTip: 'Dnes zbývá konverzací zdarma: {remaining}',
  freeSolarStatusOn: 'Připojeno',
  freeSolarStatusInUse: 'Připojeno · používá se',
  freeSolarStatusOff: 'Nepřipojeno',
  freeSolarBadgeFree: 'Zdarma',
  freeSolarBadgeKey: 'Vlastní klíč',
  freeSolarKeyOpen: 'Použít vlastní klíč Upstage',
  freeSolarKeyTitle: 'API klíč Upstage',
  freeSolarKeyMake: 'Vytvořit klíč',
  freeSolarKeyConnect: 'Připojit',
  freeSolarKeyCost: 'S vlastním klíčem Upstage se platí z vašeho účtu Upstage.',
  freeSolarKeyInUse: 'Váš klíč Upstage · bez denního limitu, platí se z účtu Upstage',
  freeSolarKeyDisconnect: 'Odpojit klíč',
  freeSolarKeyInvalid: 'Tento klíč nelze použít. Zkontrolujte, zda jste zkopírovali celý klíč.',
  freeSolarKeyNetwork:
    'Klíč se nepodařilo ověřit. Zkontrolujte připojení k internetu a stiskněte znovu.',
  freeSolarOtherAi: 'Jiné nastavení AI',
  freeSolarExhausted:
    'Dnešních {limit} konverzací Solar Free je vyčerpáno. Zdarma znovu od {time}.',
  freeSolarStartTitle: 'Začít se Solar Free',
  freeSolarStartBody:
    'Bez klíče a registrace, až 100 konverzací zdarma denně. Dlouhý úkol se může počítat jako několik konverzací. Co pošlete AI, jde do Upstage; bez volitelného souhlasu se konverzace neukládají.',
  guideOtherFreeTitle: 'Připojit jinou AI zdarma',
  guideOtherFreeBody: 'Připojit OpenRouter nebo Google Gemini.',
  freeSolarSectionTitle: 'Používat zdarma',
  freeSolarSectionBody:
    'I bez předplatného můžete připojit AI zdarma a hned ji používat. Platí denní limit.',
  freeSolarProvidedBy: 'AI zdarma od společnosti Upstage',
  freeSolarOfferTitle: 'Odeslat hned přes Solar Free?',
  freeSolarOfferBody:
    'Zdarma až 100 konverzací denně, bez přihlášení. Dlouhý úkol se může počítat jako několik konverzací. Co odešlete, jde do Upstage; bez volitelného souhlasu se konverzace neukládají.',
  freeSolarOfferSend: 'Odeslat přes Solar Free',
  freeSolarOfferOther: 'Připojit jinou AI',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Údaje shromažďuje: Upstage',
  freeSolarNoticeLead:
    'K poskytování Solar Free se tyto údaje shromažďují automaticky bez ohledu na váš souhlas.',
  freeSolarNoticeItems:
    'Údaje: informace o připojení (IP), instalační token aplikace, záznamy o používání služby\nÚčel: ověření Solar Free, správa limitu používání, prevence zneužití\nDoba uchování: 1 rok',
  freeSolarPrivacyPolicy: 'Zásady ochrany osobních údajů',
  freeSolarDataLead:
    'Vaše konverzace se ukládají jen tehdy, když souhlasíte s oběma body níže. Bez souhlasu se konverzace použijí jen k vytvoření odpovědí a neukládají se.',
  freeSolarDataAll: 'Souhlasím se všemi volitelnými body',
  freeSolarDataUse: '[Volitelné] 1. Souhlas s využitím konverzací',
  freeSolarDataUseDetail:
    'Vaše konverzace (požadavky a odpovědi) se ukládají a používají k diagnostice služby, hodnocení modelů a trénování modelů.\nDoba uchování: 1 rok\nModely, do jejichž trénování se promítly, se nemažou.\nSouhlas můžete odmítnout; odmítnutí nijak neomezuje používání Solar Free.',
  freeSolarDataUseTerms: 'Podmínky služby, článek 22',
  freeSolarDataPersonal: '[Volitelné] 2. Souhlas se shromažďováním a využitím osobních údajů',
  freeSolarDataPersonalDetail:
    'Údaje: osobní údaje obsažené ve vašich konverzacích\nÚčel: diagnostika služby, hodnocení modelů, trénování modelů\nOsobní údaje jako telefonní čísla a e-mailové adresy se před uložením zakryjí.\nDoba uchování: 1 rok\nSouhlas můžete odmítnout; odmítnutí nijak neomezuje používání Solar Free.',
  freeSolarDataDetails: 'Podrobnosti',
  freeSolarDataWithdraw:
    'V Nastavení to můžete kdykoli vypnout. Poté se už nic neukládá a uložená původní data se po 5 dnech smažou.',
  freeSolarDataNoDrive:
    'Dokud je souhlas zapnutý, soubory z Disku Google se do Solar Free neposílají.',
  freeSolarDataAgreedOn: 'Souhlas udělen {date}',
  freeSolarDataWithdrawn: 'Od teď se nic neukládá. Uložená původní data se smažou za 5 dní.',
  freeSolarMinAge:
    'Solar Free je jen pro osoby od 14 let. Osoby mladší 14 let potřebují souhlas zákonného zástupce.',
  freeSolarTermsName: 'podmínkami služby Upstage',
  freeSolarTermsPress: 'Stisknutím [{button}] souhlasíte s {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
