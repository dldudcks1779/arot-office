import type { zh } from './zh'

export const fr = {
  aiAssistant: 'Assistant IA',
  cardChecking: 'Vérification…',
  cardNotInstalled: 'Non installé',
  cardSignedOut: 'Non connecté',
  cardSigningIn: 'Connexion en cours…',
  cardReady: 'Connecté',
  cardReadyPlan: 'Connecté · {plan}',
  cardMetered: 'Connecté, mais pas avec un abonnement',
  cardMeteredAccepted: 'En service · facturé à l’usage',
  cardError: 'Impossible de vérifier la connexion',
  cardErrNeedsUpdate:
    'Le programme {provider} installé sur ce PC est trop ancien. Mettez-le à jour, puis vérifiez à nouveau.',
  cardErrNeedsUpdateVersion:
    'Le programme {provider} installé sur ce PC ({version}) est trop ancien ; la version {minimum} ou plus récente est nécessaire. Exécutez {command} dans un terminal, puis vérifiez à nouveau.',
  cardErrNeedsUpdatePath: 'Fichier exécuté par cette application :',
  cardErrNeedsUpdateWindows:
    'Mettre à jour {provider} dans WSL (Ubuntu) ou dans un autre dossier ne modifie pas ce fichier. Exécutez {command} dans Windows PowerShell.',
  claudeDesktopNote:
    "L'application de bureau Claude n'est pas Claude Code, que cette application exécute. Claude Code est un programme distinct utilisé dans un terminal, donc installer ou mettre à jour l'application de bureau ne le modifie pas.",
  cardErrTimeout:
    "Le programme {provider} n'a pas répondu à temps. Vérifiez à nouveau dans un instant.",
  cardErrFailed:
    'Un problème est survenu lors de la vérification de {provider}. Vérifiez à nouveau.',
  actionInstall: 'Installer',
  actionLogin: 'Se connecter',
  actionLoginWindow: 'Le navigateur ne s’est pas ouvert ?',
  actionLoginWithCode: 'Le navigateur affiche un code ?',
  actionLoginBrowser: 'Se connecter dans le navigateur',
  actionRecheck: 'Vérifier à nouveau',
  actionAcceptMetered: 'Utiliser quand même',
  actionInstallHelp: 'Guide d’installation officiel',
  actionOpenSettings: 'Ouvrir les paramètres',
  actionDismiss: 'Fermer',
  actionSwitchAccount: 'Se connecter avec un autre compte',
  actionLogout: 'Se déconnecter',
  installNote:
    'La commande d’installation officielle de {vendor} s’exécute dans une nouvelle fenêtre de terminal.',
  loginNote: 'La page de connexion qui s’ouvre est celle de {vendor}.',
  signingInBrowserNote:
    'Connectez-vous à votre compte {vendor} dans le navigateur qui s’est ouvert, puis autorisez l’accès. La connexion se fait d’elle-même une fois terminé.',
  signingInWindowNote:
    'Suivez les instructions en haut de la fenêtre de connexion qui vient de s’ouvrir. Connectez-vous sur la page {vendor} qui s’est ouverte dans votre navigateur : la fenêtre se ferme alors d’elle-même et la connexion se fait. Une page de connexion ouverte auparavant ne fonctionne plus ; fermez-la.',
  meteredWarning: 'Ce n’est pas un abonnement : vous payez ce que vous consommez.',
  meteredMeaning:
    'Cette connexion utilise une clé API ou un compte facturé à l’usage, ou son type n’a pas pu être confirmé. « Utiliser quand même » permet à l’IA de fonctionner avec cette connexion, et chaque requête est facturée à ce compte.',
  connectTitle: 'Connectez une IA pour commencer',
  connectBody:
    'L’IA fonctionne avec votre abonnement Claude, ChatGPT ou Google Antigravity existant. Aucune clé API n’est nécessaire.',
  connectProviderTitle: 'La connexion {provider} n’est pas utilisable pour le moment',
  connectRequestHeld:
    'Votre demande sera envoyée dès que la connexion fonctionnera. Si vous modifiez le texte, elle ne sera pas envoyée automatiquement.',
  connectKeyBody:
    'La configuration de {provider} n’est pas terminée. Terminez-la dans les paramètres ou choisissez une autre IA.',
  errNotConnected:
    'Aucune IA n’est connectée. Connectez d’abord un abonnement Claude, ChatGPT, Codex ou Antigravity, ou une IA gratuite.',
  errNotInstalled: 'Le programme {provider} est introuvable sur ce PC.',
  errSignedOut: 'La connexion à {provider} a expiré. Reconnectez-vous pour continuer.',
  errRateLimit: 'La limite de l’abonnement {provider} est atteinte.',
  errRateLimitReset:
    'La limite de l’abonnement {provider} est atteinte. Réinitialisation à {time}.',
  errChatGptAppLimit:
    'Cette application a épuisé l’utilisation de ChatGPT dont elle dispose. Il peut s’agir de la limite de tout votre forfait ou d’une limite fixée pour cette application. Vérifiez dans ChatGPT, sous Paramètres → Utilisation.',
  errUnsafeTools:
    'Le programme {provider} a démarré avec ses propres outils activés ; l’exécution a été arrêtée par sécurité.',
  errMeteredNotAccepted:
    'La connexion {provider} est facturée à l’usage et vous ne l’avez pas encore autorisée. Choisissez « Utiliser quand même » dans les paramètres de connexion pour l’utiliser.',
  errNeedsUpdate:
    'Le programme {provider} est trop ancien pour cette fonction. Mettez-le à jour puis réessayez.',
  errHeadlessLimit: 'La limite horaire des requêtes automatiques est atteinte.',
  errHeadlessLimitReset:
    'La limite horaire des requêtes automatiques est atteinte. Les requêtes seront de nouveau possibles à {time}.',
  connectFreeHint:
    'Pas d’abonnement ? Vous pouvez connecter une IA gratuite dans les paramètres en une minute environ.',
  actionConnectFree: 'Connecter avec une clé API',
  errFreeLimit:
    'Le quota gratuit du jour est épuisé. Réessayez demain ou choisissez une autre IA dans les paramètres.',
  errFreeLimitReset:
    'Le quota gratuit du jour est épuisé. Vous pourrez de nouveau l’utiliser à {time}.',
  errFreeTierModel:
    "Ce modèle n'a pas d'offre gratuite : une clé gratuite ne peut pas l'utiliser. Choisissez un modèle couvert par l'offre gratuite (un modèle Flash, par exemple) ou activez la facturation dans la console du fournisseur.",
  continueWith: 'Continuer avec {provider}',
  continueMeteredNote:
    'La connexion {provider} n’est pas un abonnement : continuer est facturé à l’usage.',
  usageLine: '{percent} % utilisés · réinitialisation à {time}',
  usageWindowFiveHour: 'Limite sur 5 heures',
  usageWindowSevenDay: 'Limite sur 7 jours',
  noticeTitle: 'Avant d’utiliser l’IA avec votre abonnement',
  noticeSend:
    'Le contenu du document et votre conversation sont envoyés à Anthropic, OpenAI ou Google sous votre propre compte. Chaque requête contient aussi le nom, le titre et la description de chaque compétence réglée sur « L’IA décide » ; les compétences utilisées et les fichiers de compétence lus par l’IA sont envoyés avec eux.',
  noticeTraining:
    'L’utilisation de ce contenu pour entraîner l’IA dépend des paramètres de votre propre compte auprès de cette société.',
  noticeCodexHistory:
    'Cette application désactive l’enregistrement de l’historique des conversations de Codex, mais Codex peut tout de même conserver ses propres journaux de diagnostic sur ce PC.',
  noticePdfWholeDocument:
    'Dans l’éditeur PDF, la lecture de pages par l’IA et la traduction de documents peuvent envoyer des images des pages et tout le texte du document.',
  noticeAck: 'Compris',
  codexNotice:
    'Utiliser un abonnement Codex dans une application n’est pas une méthode officiellement recommandée par OpenAI.',
  truncatedNotice: 'L’entrée était trop longue : une partie a été coupée avant l’envoi.',
  pickerAuto: 'Automatique',
  pickerAutoUsing: 'Automatique · {provider}',
  pickerAutoUsingModel: 'Automatique · {provider} · {model}',
  pickerDefaultModel: 'Modèle par défaut',
  pickerDefaultModelNamed: 'Modèle par défaut · {model}',
  pickerSubscription: 'Abonnement',
  pickerPaid: 'Payant',
  pickerPaidTitle: 'Facturé à l’usage, non couvert par un abonnement',
  pickerNotConnected: 'Connecter l’IA',
  guideQuestion: 'Quelle IA utilisez-vous déjà ?',
  guidePathClaudeTitle: 'J’ai un abonnement Claude payant',
  guidePathClaudeBody:
    'Un forfait Pro ou Max est nécessaire. Un compte Claude gratuit ne peut pas se connecter.',
  guidePathCodexTitle: 'J’utilise ChatGPT',
  guidePathCodexBody:
    'Connectez-vous au programme Codex d’OpenAI avec votre compte ChatGPT. Le forfait gratuit ne permet qu’une utilisation limitée.',
  guidePathFreeTitle: 'Aucun pour l’instant',
  guidePathFreeBody:
    'Connectez une IA gratuite en une minute environ. Tant que vous l’utilisez gratuitement, ce que vous envoyez peut servir à améliorer l’IA de cette entreprise.',
  guideBack: 'Choisir une autre méthode',
  guideBadgeReady: 'Connecté',
  guideBadgeInstalled: 'Installé',
  guideBadgeCheck: 'À vérifier',
  guideStepsLabel: 'Étapes de connexion',
  stepInstall: 'Installer le programme',
  stepLogin: 'Se connecter',
  stepReady: 'Connecté',
  installReturnNote:
    'Pendant le téléchargement, cette fenêtre peut ne rien afficher pendant quelques minutes. Laissez-la ouverte. Une fois l’installation terminée, revenez ici. L’application vérifie à nouveau d’elle-même.',
  loginHowNote:
    'Un navigateur s’ouvre quand vous cliquez. Connectez-vous avec votre compte {vendor} et cliquez sur Autoriser : la connexion se fait d’elle-même.',
  signingInStalledNote:
    'Si aucune page de connexion ne s’est ouverte dans votre navigateur, ouvrez la fenêtre de connexion avec le bouton ci-dessous. Si vous êtes encore en train de vous connecter dans le navigateur, terminez plutôt là-bas : le bouton interrompt cette connexion et tout recommence depuis le début.',
  actionLoginWindowOpen: 'Ouvrir la fenêtre de connexion',
  loginUnfinishedNote:
    "La connexion n'a pas abouti. Si le navigateur affiche un code, il faut le coller dans la fenêtre de connexion : ouvrez-la et reconnectez-vous à cet endroit. Un code affiché auparavant ne fonctionne plus.",
  loginWindowTitle: 'Connexion à {provider}',
  loginWindowIntro:
    'Ceci est la fenêtre de connexion du programme {provider}. Le texte en anglais ci-dessous provient du programme {provider}.',
  loginWindowStepBrowser:
    'Quand la page de connexion {vendor} s’ouvre dans votre navigateur, connectez-vous et autorisez l’accès. Cette fenêtre se ferme ensuite d’elle-même.',
  loginWindowStepAddress:
    'Si aucun navigateur ne s’est ouvert, sélectionnez l’adresse ci-dessous qui commence par https:// en faisant glisser la souris dessus, puis faites un clic droit pour la copier. Collez-la dans la barre d’adresse de votre navigateur pour ouvrir la page de connexion.',
  loginWindowStepCode:
    'Si le navigateur affiche un code après la connexion, copiez le code en entier (avec son bouton de copie s’il y en a un). Faites un clic droit une fois dans cette fenêtre pour le coller, puis appuyez sur Entrée. Il est normal que le code collé ne s’affiche pas.',
  loginWindowStepInvalid:
    'Si vous voyez "Invalid code", le code n’a pas été copié en entier. Laissez cette fenêtre ouverte, copiez de nouveau le code et collez-le.',
  loginWindowClosing:
    'La connexion n’a pas abouti. Après avoir lu les messages ci-dessus, appuyez sur Entrée pour fermer cette fenêtre. Pour réessayer, cliquez de nouveau sur le bouton de connexion.',
  actionCancelLogin: 'Annuler la connexion',
  actionUpdate: 'Mettre à jour',
  updateNote:
    'La mise à jour officielle de {vendor} s’exécute dans une nouvelle fenêtre quand vous cliquez. Une fois terminée, revenez ici.',
  guideInfoHint:
    'Toujours bloqué ? Copiez les informations de connexion et envoyez-les à la personne qui vous aide. Elles ne contiennent ni compte ni chemin de fichier.',
  actionCopyInfo: 'Copier les infos pour obtenir de l’aide',
  copyInfoDone: 'Copié',
  actionConnectHelp: 'Voir chaque étape à l’écran (page en coréen)',
  guidePathChatGptBody:
    'Connectez-vous avec votre compte ChatGPT et utilisez votre forfait. Rien à installer. Le forfait gratuit ne permet qu’une utilisation limitée.',
  guideUseCodex: 'Vous utilisez déjà le programme Codex sur ce PC ? Se connecter avec Codex',
  guideUseDirect: 'Se connecter directement dans l’application, sans Codex',
  chatgptLoginNote:
    'Une page de connexion ChatGPT s’ouvre dans votre navigateur. Connectez-vous et autorisez cette application à utiliser votre forfait ChatGPT ; la connexion se fait ensuite d’elle-même.',
  chatgptLoginUnfinishedNote:
    'La connexion n’a pas abouti. Appuyez de nouveau pour recommencer. Pour vous connecter, vous devez autoriser l’utilisation de votre forfait ChatGPT.',
  chatgptLoginNoPlanNote:
    'Vous êtes connecté à ChatGPT, mais cette application n’a pas reçu l’autorisation d’utiliser votre forfait. Appuyez de nouveau et autorisez l’utilisation du forfait sur la page d’autorisation. Si vous l’avez déjà autorisée, OpenAI ne propose peut-être pas cet usage pour votre compte (par exemple un compte géré par une entreprise ou une école) ou pour votre forfait. Vous pouvez alors vous connecter avec le programme Codex.',
  chatgptLoginDeniedNote:
    'Vous vous êtes connecté dans le navigateur, mais OpenAI n’a pas accepté cette connexion, ou sa réponse n’a pas pu être vérifiée. Vérifiez que la date et l’heure de ce PC sont justes, puis appuyez de nouveau pour recommencer.',
  chatgptLoginNetworkNote:
    'La connexion n’a pas pu aboutir : OpenAI était injoignable ou aucun navigateur ne s’est ouvert. Vérifiez la connexion Internet (y compris réseau d’entreprise, VPN ou proxy), puis appuyez de nouveau.',
  chatgptLoginWorkspacePolicyNote:
    'Ce compte ChatGPT appartient à un espace de travail géré par une entreprise ou un établissement scolaire, et OpenAI n’autorise pas les applications à utiliser le forfait ChatGPT d’un espace de travail. L’administrateur de l’espace de travail n’a aucun réglage pour autoriser cette application ; vous reconnecter ne changera rien. Connectez-vous avec un compte ChatGPT personnel (Go, Plus ou Pro) ou passez par la carte Codex.',
  chatgptLoginNotAllowedNote:
    'Vous n’avez pas autorisé cette application à utiliser votre forfait ChatGPT, ou le navigateur est revenu de la connexion avec un échec. Appuyez de nouveau, connectez-vous et autorisez-la sur la page d’autorisation.',
  chatgptSigningInNote:
    'Connectez-vous avec votre compte ChatGPT dans le navigateur qui s’est ouvert, puis autorisez cette application à utiliser votre forfait. La connexion se fait d’elle-même.',
  chatgptPlanNote:
    'L’IA de cette application fonctionne avec votre forfait ChatGPT. La déconnexion ne concerne que cette application ; les autres programmes de ce PC restent connectés.',
  actionContinueWithChatGpt: 'Continuer avec ChatGPT',
  actionManageUsage: 'Gérer l’utilisation',
  browserPageDoneTitle: "Finalisation dans l'application",
  browserPageDoneBody:
    "Fermez cet onglet et revenez à l'application. Elle termine la connexion et vous montre le résultat.",
  browserPageFailedTitle: "La connexion n'a pas abouti",
  browserPageFailedBody: "Revenez à l'application et réessayez.",
  cardOff: 'Désactivé dans cette application',
  offNote:
    'Cette application ne lance pas le programme {provider} et ne vérifie pas son état. La connexion de {provider} sur ce PC et son utilisation dans un terminal restent inchangées.',
  offElsewhereNote: 'Vous pouvez le réactiver dans Paramètres → IA.',
  offSwitchNote:
    '« Ne pas utiliser dans cette application » garde la connexion de {provider} sur ce PC et n’arrête que cette application. Se déconnecter s’applique à tout le PC.',
  actionTurnOff: 'Ne pas utiliser dans cette application',
  actionTurnOn: 'Utiliser à nouveau',
  connectOffTitle: '{provider} est désactivé dans cette application',
  connectOffBody:
    'Cliquez sur « Utiliser à nouveau » sur la carte {provider} dans Paramètres → IA, ou choisissez une autre IA.',
  errOffInApp:
    '{provider} est désactivé dans cette application : rien n’a été lancé. Vous pouvez le réactiver dans Paramètres → IA.',
  guideBadgeOff: 'Désactivé',
  guidePathAntigravityTitle: 'J’utilise Google Antigravity',
  guidePathAntigravityBody:
    'Connectez-vous au programme Antigravity de Google avec votre compte Google pour utiliser votre offre Google AI.',
  antigravityCardNote:
    'Fonctionne dans le panneau IA et en mode Agent via le protocole officiel ACP de la CLI Antigravity. Selon les conditions de Google, des employés et prestataires de Google peuvent consulter vos échanges, qui peuvent servir à améliorer les produits Google : n’envoyez pas de documents confidentiels. Leur utilisation à des fins d’amélioration se règle dans les paramètres d’Antigravity. Réservé aux personnes de 18 ans et plus. Depuis cette application, aucun crédit IA n’est dépensé une fois la limite du forfait atteinte.',
  copilotCardNote:
    'Cette connexion est à l’essai. « Automatique » ne la choisit pas : sélectionnez-la vous-même pour l’utiliser. Elle fonctionne uniquement dans le panneau IA. Chaque demande consomme les crédits IA de votre forfait Copilot, et un forfait gratuit peut vite atteindre sa limite. Avec un forfait individuel, vos échanges peuvent servir à entraîner des modèles sauf si vous le désactivez dans les paramètres GitHub ; n’envoyez donc rien de confidentiel. Si vous êtes connecté à GitHub CLI, cette connexion est utilisée. Les documents Google Drive ne sont pas envoyés par cette connexion.',
  errChatOnly:
    'La connexion {provider} ne fonctionne que dans le chat IA. Pour cette tâche, choisissez une autre IA dans Paramètres → IA.',
  freeSolarDesc:
    "Jusqu'à 100 conversations gratuites par jour, sans connexion ni clé API. Une longue tâche peut compter pour plusieurs conversations. Il n'est utilisé que lorsqu'il est activé, et aucune autre IA ne bascule vers lui d'elle-même.",
  freeSolarTurnOn: 'Activer',
  freeSolarTurnOff: 'Désactiver',
  freeSolarOn: 'Activé',
  freeSolarOff: 'Désactivé',
  freeSolarStarting: 'Démarrage…',
  freeSolarQuota:
    "Conversations gratuites restantes aujourd'hui : {remaining}/{limit} (réinitialisation à minuit, heure de Corée)",
  freeSolarPrivacy:
    "Lorsqu'il est activé, votre conversation et le jeton d'utilisation gratuite de cette installation sont envoyés au service Solar Free. Le service déduit le pays et le réseau de l'adresse de connexion. Sans le consentement facultatif, vos conversations ne sont pas enregistrées.",
  errSolarDaily:
    "Les conversations gratuites d'aujourd'hui sont épuisées. Réinitialisation à minuit, heure de Corée.",
  errSolarDailyReset:
    "Les conversations gratuites d'aujourd'hui sont épuisées. Vous pourrez l'utiliser à nouveau à {time}.",
  errSolarNetworkDaily:
    "L'utilisation gratuite de ce réseau pour aujourd'hui est épuisée. Utilisez un autre réseau ou réessayez après minuit, heure de Corée.",
  errSolarMonth:
    "Le quota Solar Free de ce mois est épuisé. Vous pourrez l'utiliser à nouveau le mois prochain.",
  errSolarShared:
    "L'utilisation gratuite est limitée sur ce réseau car elle a eu lieu aujourd'hui depuis plusieurs réseaux. Elle reste possible sur les réseaux déjà utilisés aujourd'hui.",
  errSolarTooNew:
    "L'utilisation gratuite est limitée pour un moment. Réessayez dans quelques heures.",
  errSolarRevoked:
    "Le droit d'utilisation gratuite a été retiré. Réactivez Solar Free dans Paramètres → IA.",
  errSolarRegion:
    "Solar Free ne peut pas être lancé depuis l'étranger pour le moment. Réessayez plus tard.",
  errSolarNetwork: "Solar Free n'est pas disponible sur ce réseau (cloud ou hébergement).",
  errSolarInstallLimit:
    "Trop d'installations ont démarré l'utilisation gratuite sur ce réseau. Réessayez demain.",
  errSolarPaused:
    "Solar Free est en pause. Ce sera vérifié au prochain démarrage de l'application.",
  errSolarInstallsPaused: 'Solar Free ne peut pas être lancé pour le moment. Réessayez plus tard.',
  errSolarTooLarge: 'Le contenu est trop long. Raccourcissez la conversation et réessayez.',
  errSolarRejected:
    "La demande n'a pas pu être traitée. Raccourcissez le contenu ou retirez les images, puis réessayez.",
  errSolarFailed: "La demande n'a pas pu être traitée.",
  errSolarUnavailable: "Une erreur temporaire s'est produite. Réessayez dans un instant.",
  errSolarUnreachable: 'Impossible de joindre Solar Free. Vérifiez votre connexion Internet.',
  errSolarOffTopic:
    'Solar Free sert uniquement au travail sur les documents dans cette application. Si votre demande portait sur le document, ajoutez « dans ce document » et renvoyez-la.',
  connectFreeSolarTitle: 'Solar Free est désactivé',
  connectFreeSolarBody:
    "Activez Solar Free dans Paramètres → IA pour l'utiliser tout de suite, sans connexion. Vous pouvez aussi choisir une autre IA.",
  freeSolarQuotaLine: "{remaining} conversations gratuites sur {limit} restantes aujourd'hui",
  freeSolarQuotaTip: "{remaining} conversations gratuites restantes aujourd'hui",
  freeSolarStatusOn: 'Connecté',
  freeSolarStatusInUse: 'Connecté · utilisé',
  freeSolarStatusOff: 'Non connecté',
  freeSolarBadgeFree: 'Gratuit',
  freeSolarBadgeKey: 'Clé personnelle',
  freeSolarKeyOpen: 'Utiliser ma propre clé Upstage',
  freeSolarKeyTitle: 'Clé API Upstage',
  freeSolarKeyMake: 'Créer une clé',
  freeSolarKeyConnect: 'Connecter',
  freeSolarKeyCost: 'Avec votre propre clé Upstage, votre compte Upstage est facturé.',
  freeSolarKeyInUse:
    'Votre clé Upstage · pas de limite quotidienne, facturé sur votre compte Upstage',
  freeSolarKeyDisconnect: 'Déconnecter la clé',
  freeSolarKeyInvalid:
    'Cette clé ne peut pas être utilisée. Vérifiez que vous avez copié la clé entière.',
  freeSolarKeyNetwork:
    "La clé n'a pas pu être vérifiée. Vérifiez votre connexion Internet et appuyez de nouveau.",
  freeSolarOtherAi: 'Autres réglages IA',
  freeSolarExhausted:
    "Les {limit} conversations Solar Free d'aujourd'hui sont épuisées. Vous pourrez l'utiliser gratuitement à nouveau à partir de {time}.",
  freeSolarStartTitle: 'Commencer avec Solar Free',
  freeSolarStartBody:
    "Sans clé ni inscription, jusqu'à 100 conversations gratuites par jour. Une longue tâche peut compter pour plusieurs conversations. Ce que vous envoyez à l'IA est transmis à Upstage ; sans le consentement facultatif, vos conversations ne sont pas enregistrées.",
  guideOtherFreeTitle: 'Connecter une autre IA gratuite',
  guideOtherFreeBody: 'Connecter OpenRouter ou Google Gemini.',
  freeSolarSectionTitle: 'Utiliser gratuitement',
  freeSolarSectionBody:
    "Même sans abonnement, vous pouvez connecter une IA gratuite et l'utiliser tout de suite. Il y a une limite quotidienne.",
  freeSolarProvidedBy: 'IA gratuite fournie par Upstage',
  freeSolarOfferTitle: 'Envoyer maintenant avec Solar Free ?',
  freeSolarOfferBody:
    "Gratuit jusqu'à 100 conversations par jour, sans connexion. Une longue tâche peut compter pour plusieurs conversations. Ce que vous envoyez part chez Upstage ; sans le consentement facultatif, vos conversations ne sont pas enregistrées.",
  freeSolarOfferSend: 'Envoyer avec Solar Free',
  freeSolarOfferOther: 'Connecter une autre IA',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Collecte effectuée par : Upstage',
  freeSolarNoticeLead:
    'Pour fournir Solar Free, les informations suivantes sont collectées automatiquement, que vous donniez votre consentement ou non.',
  freeSolarNoticeItems:
    "Données : informations de connexion (IP), jeton d'installation de l'application, historique d'utilisation du service\nFinalité : authentification Solar Free, gestion de la limite d'utilisation, prévention des abus\nDurée de conservation : 1 an",
  freeSolarPrivacyPolicy: 'Politique de confidentialité',
  freeSolarDataLead:
    "Vos conversations ne sont enregistrées que si vous acceptez les deux points ci-dessous. Sinon, elles ne servent qu'à produire les réponses et ne sont pas enregistrées.",
  freeSolarDataAll: 'Tout accepter (points facultatifs)',
  freeSolarDataUse: "[Facultatif] 1. Consentement à l'utilisation des conversations",
  freeSolarDataUseDetail:
    "Vos conversations (requêtes et réponses) sont enregistrées et utilisées pour le diagnostic du service, l'évaluation des modèles et l'entraînement des modèles.\nDurée de conservation : 1 an\nLes modèles entraînés avec ces données ne sont pas supprimés.\nVous pouvez refuser ; ce refus ne limite en rien l'utilisation de Solar Free.",
  freeSolarDataUseTerms: "Conditions d'utilisation, article 22",
  freeSolarDataPersonal:
    '[Facultatif] 2. Consentement à la collecte et à l’utilisation des données personnelles',
  freeSolarDataPersonalDetail:
    "Données : données personnelles contenues dans vos conversations\nFinalité : diagnostic du service, évaluation des modèles, entraînement des modèles\nLes données personnelles comme les numéros de téléphone et les adresses e-mail sont masquées avant l'enregistrement.\nDurée de conservation : 1 an\nVous pouvez refuser ; ce refus ne limite en rien l'utilisation de Solar Free.",
  freeSolarDataDetails: 'Détails',
  freeSolarDataWithdraw:
    "Vous pouvez désactiver ces options à tout moment dans les Paramètres. Ensuite, plus rien n'est enregistré, et les données d'origine enregistrées sont supprimées au bout de 5 jours.",
  freeSolarDataNoDrive:
    'Tant que vous consentez, les fichiers Google Drive ne sont pas envoyés à Solar Free.',
  freeSolarDataAgreedOn: 'Accepté le {date}',
  freeSolarDataWithdrawn:
    "Désormais, plus rien n'est enregistré. Les données d'origine enregistrées seront supprimées dans 5 jours.",
  freeSolarMinAge:
    'Solar Free est réservé aux personnes de 14 ans et plus. Avant 14 ans, l’accord d’un représentant légal est nécessaire.',
  freeSolarTermsName: "les conditions d'utilisation d'Upstage",
  freeSolarTermsPress: 'En appuyant sur [{button}], vous acceptez {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
