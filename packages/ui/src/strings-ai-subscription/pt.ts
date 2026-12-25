import type { zh } from './zh'

export const pt = {
  aiAssistant: 'Assistente de IA',
  cardChecking: 'Verificando…',
  cardNotInstalled: 'Não instalado',
  cardSignedOut: 'Sem login',
  cardSigningIn: 'Entrando…',
  cardReady: 'Conectado',
  cardReadyPlan: 'Conectado · {plan}',
  cardMetered: 'Login feito, mas não com uma assinatura',
  cardMeteredAccepted: 'Em uso · cobrado por consumo',
  cardError: 'Não foi possível verificar a conexão',
  cardErrNeedsUpdate:
    'O programa {provider} neste PC é antigo demais. Atualize-o e verifique novamente.',
  cardErrNeedsUpdateVersion:
    'O programa {provider} neste PC ({version}) é antigo demais; é necessária a versão {minimum} ou mais recente. Execute {command} em um terminal e verifique novamente.',
  cardErrNeedsUpdatePath: 'Arquivo que este aplicativo executa:',
  cardErrNeedsUpdateWindows:
    'Atualizar o {provider} dentro do WSL (Ubuntu) ou em outra pasta não altera este arquivo. Execute {command} no Windows PowerShell.',
  claudeDesktopNote:
    'O aplicativo de desktop do Claude não é o Claude Code, que é o que este aplicativo executa. O Claude Code é um programa separado usado no terminal, então instalar ou atualizar o aplicativo de desktop não o altera.',
  cardErrTimeout: 'O programa {provider} não respondeu a tempo. Verifique novamente em instantes.',
  cardErrFailed: 'Algo deu errado ao verificar {provider}. Verifique novamente.',
  actionInstall: 'Instalar',
  actionLogin: 'Entrar',
  actionLoginWindow: 'O navegador não abriu?',
  actionLoginWithCode: 'O navegador mostrou um código?',
  actionLoginBrowser: 'Entrar no navegador',
  actionRecheck: 'Verificar novamente',
  actionAcceptMetered: 'Usar mesmo assim',
  actionInstallHelp: 'Guia oficial de instalação',
  actionOpenSettings: 'Abrir configurações',
  actionDismiss: 'Fechar',
  actionSwitchAccount: 'Entrar com outra conta',
  actionLogout: 'Sair',
  installNote:
    'O comando oficial de instalação da {vendor} é executado em uma nova janela de terminal.',
  loginNote: 'A página de login que se abre é da própria {vendor}.',
  signingInBrowserNote:
    'Entre na sua conta da {vendor} no navegador que abriu e permita o acesso. A conexão é feita sozinha quando você terminar.',
  signingInWindowNote:
    'Siga as instruções no topo da janela de login que acabou de abrir. Entre na página de login da {vendor} que abriu no navegador: a janela fecha sozinha e a conexão é concluída. Uma página de login que já estava aberta antes não funciona mais; feche-a.',
  meteredWarning: 'Isto não é uma assinatura: você paga pelo que usar.',
  meteredMeaning:
    'Este login usa uma chave de API ou uma conta de pagamento por consumo, ou não foi possível confirmar o tipo. “Usar mesmo assim” permite que a IA funcione com esta conexão, e cada solicitação é cobrada dessa conta.',
  connectTitle: 'Conecte uma IA para começar',
  connectBody:
    'A IA funciona com a assinatura Claude, ChatGPT ou Google Antigravity que você já tem. Não é preciso chave API.',
  connectProviderTitle: 'A conexão {provider} não pode ser usada agora',
  connectRequestHeld:
    'O seu pedido será enviado assim que a conexão funcionar. Se alterar o texto, ele não será enviado automaticamente.',
  connectKeyBody:
    'A configuração de {provider} não foi concluída. Conclua-a nas Configurações ou escolha outra IA.',
  errNotConnected:
    'Nenhuma IA está conectada. Conecte primeiro uma assinatura Claude, ChatGPT, Codex ou Antigravity, ou uma IA gratuita.',
  errNotInstalled: 'O programa {provider} não foi encontrado neste PC.',
  errSignedOut: 'O login em {provider} expirou. Entre novamente para continuar.',
  errRateLimit: 'O limite da assinatura {provider} foi atingido.',
  errRateLimitReset:
    'O limite da assinatura {provider} foi atingido. Ele será redefinido às {time}.',
  errChatGptAppLimit:
    'Este aplicativo esgotou o uso do ChatGPT de que dispõe. Pode ser o limite de todo o seu plano ou um limite definido para este aplicativo. Confira no ChatGPT, em Configurações → Uso.',
  errUnsafeTools:
    'O programa {provider} foi iniciado com as próprias ferramentas ativadas, então a execução foi interrompida por segurança.',
  errMeteredNotAccepted:
    'A conexão {provider} é cobrada por consumo e você ainda não a permitiu. Escolha “Usar mesmo assim” nas configurações de conexão para usá-la.',
  errNeedsUpdate:
    'O programa {provider} é antigo demais para este recurso. Atualize-o e tente novamente.',
  errHeadlessLimit: 'O limite por hora de solicitações automáticas foi atingido.',
  errHeadlessLimitReset:
    'O limite por hora de solicitações automáticas foi atingido. Elas voltam a ser possíveis às {time}.',
  connectFreeHint:
    'Não tem assinatura? Você pode conectar uma IA gratuita nas Configurações em cerca de um minuto.',
  actionConnectFree: 'Conectar com uma chave de API',
  errFreeLimit:
    'O uso gratuito de hoje acabou. Tente novamente amanhã ou escolha outra IA nas Configurações.',
  errFreeLimitReset: 'O uso gratuito de hoje acabou. Você poderá usá-lo novamente às {time}.',
  errFreeTierModel:
    'Este modelo não tem nível gratuito, então uma chave gratuita não pode usá-lo. Escolha um modelo incluído no nível gratuito (como um modelo Flash) ou ative o faturamento no console do provedor.',
  continueWith: 'Continuar com {provider}',
  continueMeteredNote:
    'A conexão {provider} não é uma assinatura: continuar é cobrado por consumo.',
  usageLine: '{percent}% usado · redefine às {time}',
  usageWindowFiveHour: 'Limite de 5 horas',
  usageWindowSevenDay: 'Limite de 7 dias',
  noticeTitle: 'Antes de usar a IA com a sua assinatura',
  noticeSend:
    'O conteúdo do documento e a sua conversa são enviados à Anthropic, à OpenAI ou ao Google pela sua própria conta. Cada solicitação leva também o nome, o título e a descrição de cada habilidade configurada como “A IA decide”; também são enviadas as habilidades em uso e os arquivos de habilidade que a IA lê.',
  noticeTraining:
    'Se esse conteúdo é usado para treinar IA depende das configurações da sua própria conta nessa empresa.',
  noticeCodexHistory:
    'Este aplicativo desativa o salvamento do histórico de conversas do Codex, mas o Codex ainda pode manter seus próprios registros de diagnóstico neste PC.',
  noticePdfWholeDocument:
    'No editor de PDF, a leitura de páginas com IA e a tradução de documentos podem enviar imagens das páginas e todo o texto do documento.',
  noticeAck: 'Entendi',
  codexNotice:
    'Usar uma assinatura do Codex dentro de um aplicativo não é um método oficialmente recomendado pela OpenAI.',
  truncatedNotice: 'A entrada era longa demais, então parte dela foi cortada antes do envio.',
  pickerAuto: 'Automático',
  pickerAutoUsing: 'Automático · {provider}',
  pickerAutoUsingModel: 'Automático · {provider} · {model}',
  pickerDefaultModel: 'Modelo padrão',
  pickerDefaultModelNamed: 'Modelo padrão · {model}',
  pickerSubscription: 'Assinatura',
  pickerPaid: 'Pago',
  pickerPaidTitle: 'Cobrado por consumo, não coberto por assinatura',
  pickerNotConnected: 'Conectar IA',
  guideQuestion: 'Qual IA você já usa?',
  guidePathClaudeTitle: 'Tenho uma assinatura paga do Claude',
  guidePathClaudeBody:
    'É preciso ter um plano Pro ou Max. Uma conta gratuita do Claude não consegue se conectar.',
  guidePathCodexTitle: 'Uso o ChatGPT',
  guidePathCodexBody:
    'Entre no programa Codex da OpenAI com sua conta do ChatGPT. O plano gratuito permite pouco uso.',
  guidePathFreeTitle: 'Nenhuma ainda',
  guidePathFreeBody:
    'Conecte uma IA gratuita em cerca de um minuto. Enquanto você usa de graça, o que você envia pode ser usado para melhorar a IA dessa empresa.',
  guideBack: 'Escolher outra forma',
  guideBadgeReady: 'Conectado',
  guideBadgeInstalled: 'Instalado',
  guideBadgeCheck: 'Verificar',
  guideStepsLabel: 'Etapas da conexão',
  stepInstall: 'Instalar o programa',
  stepLogin: 'Entrar',
  stepReady: 'Conectado',
  installReturnNote:
    'Durante o download, aquela janela pode não mostrar nada por alguns minutos. Deixe-a aberta. Quando a instalação terminar, volte para cá. O app verifica de novo sozinho.',
  loginHowNote:
    'Ao clicar, um navegador se abre. Entre com sua conta da {vendor} e clique em Permitir; a conexão é concluída sozinha.',
  signingInStalledNote:
    'Se nenhuma página de login abriu no navegador, abra a janela de login com o botão abaixo. Se você ainda está entrando pelo navegador, termine por lá: o botão interrompe esse login e recomeça do início.',
  actionLoginWindowOpen: 'Abrir a janela de login',
  loginUnfinishedNote:
    'O início de sessão não terminou. Se o navegador mostrou um código, é preciso colá-lo na janela de início de sessão: abra a janela e inicie sessão novamente ali. Um código mostrado antes já não funciona.',
  loginWindowTitle: 'Login em {provider}',
  loginWindowIntro:
    'Esta é a janela de login do programa {provider}. O texto em inglês abaixo vem do programa {provider}.',
  loginWindowStepBrowser:
    'Quando a página de login da {vendor} abrir no navegador, entre e permita o acesso. Depois, esta janela fecha sozinha.',
  loginWindowStepAddress:
    'Se nenhum navegador abriu, arraste o mouse sobre o endereço abaixo que começa com https:// para selecioná-lo e clique com o botão direito para copiá-lo. Cole-o na barra de endereços do navegador para abrir a página de login.',
  loginWindowStepCode:
    'Se o navegador mostrar um código depois que você entrar, copie o código inteiro (use o botão de copiar, se houver). Clique uma vez com o botão direito dentro desta janela para colá-lo e pressione Enter. É normal que o código colado não apareça.',
  loginWindowStepInvalid:
    'Se aparecer "Invalid code", o código não foi copiado por inteiro. Não feche esta janela, copie o código de novo e cole-o.',
  loginWindowClosing:
    'O login não foi concluído. Depois de ler as mensagens acima, pressione Enter para fechar esta janela. Para tentar de novo, clique outra vez no botão de login.',
  actionCancelLogin: 'Cancelar login',
  actionUpdate: 'Atualizar',
  updateNote:
    'Ao clicar, a atualização oficial da {vendor} é executada em uma nova janela. Quando terminar lá, volte para cá.',
  guideInfoHint:
    'Ainda não funciona? Copie as informações da conexão e envie para quem está ajudando você. Elas não incluem conta nem caminhos de arquivos.',
  actionCopyInfo: 'Copiar informações para ajuda',
  copyInfoDone: 'Copiado',
  actionConnectHelp: 'Ver cada passo na tela (página em coreano)',
  guidePathChatGptBody:
    'Entre com sua conta do ChatGPT e use o seu plano. Não é preciso instalar nada. O plano gratuito permite pouco uso.',
  guideUseCodex: 'Já usa o programa Codex neste PC? Conectar com o Codex',
  guideUseDirect: 'Conectar direto no aplicativo, sem o Codex',
  chatgptLoginNote:
    'Uma página de login do ChatGPT abre no navegador. Entre e permita que este aplicativo use seu plano do ChatGPT; a conexão é concluída sozinha.',
  chatgptLoginUnfinishedNote:
    'O login não terminou. Pressione de novo para recomeçar. Para conectar, você precisa permitir o uso do seu plano do ChatGPT.',
  chatgptLoginNoPlanNote:
    'Você entrou no ChatGPT, mas este aplicativo não recebeu permissão para usar seu plano. Pressione de novo e permita o uso do plano na página de autorização. Se você já permitiu, talvez a OpenAI não ofereça esse uso para sua conta (por exemplo, uma conta gerenciada por uma empresa ou escola) ou para seu plano. Nesse caso, você pode conectar com o programa Codex.',
  chatgptLoginDeniedNote:
    'Você entrou no navegador, mas a OpenAI não aceitou esta conexão, ou a resposta dela não pôde ser verificada. Confira se a data e a hora deste PC estão certas e pressione de novo para recomeçar.',
  chatgptLoginNetworkNote:
    'Não foi possível concluir o login: não deu para alcançar a OpenAI ou nenhum navegador abriu. Verifique a conexão com a internet (incluindo rede da empresa, VPN ou proxy) e pressione de novo.',
  chatgptLoginWorkspacePolicyNote:
    'Esta conta ChatGPT pertence a um espaço de trabalho gerido por uma empresa ou escola, e a OpenAI não permite que aplicações usem o plano ChatGPT de um espaço de trabalho. O administrador do espaço de trabalho não tem nenhuma definição para permitir esta aplicação, por isso iniciar sessão novamente não vai ajudar. Inicie sessão com uma conta ChatGPT pessoal (Go, Plus ou Pro) ou ligue-se pelo cartão Codex.',
  chatgptLoginNotAllowedNote:
    'Você não permitiu que este aplicativo use seu plano do ChatGPT, ou o navegador voltou do login com uma falha. Pressione de novo, entre e permita na página de autorização.',
  chatgptSigningInNote:
    'Entre com sua conta do ChatGPT no navegador que abriu e permita que este aplicativo use seu plano. A conexão é concluída sozinha.',
  chatgptPlanNote:
    'A IA deste aplicativo funciona com o seu plano do ChatGPT. Desconectar encerra o uso só neste aplicativo; os outros programas deste PC continuam conectados.',
  actionContinueWithChatGpt: 'Continuar com o ChatGPT',
  actionManageUsage: 'Gerenciar uso',
  browserPageDoneTitle: 'Concluindo no aplicativo',
  browserPageDoneBody:
    'Feche esta aba e volte ao aplicativo. Ele conclui a conexão e mostra o resultado.',
  browserPageFailedTitle: 'A conexão não foi concluída',
  browserPageFailedBody: 'Volte ao aplicativo e tente novamente.',
  cardOff: 'Desativado neste aplicativo',
  offNote:
    'Este aplicativo não executa o programa {provider} nem verifica o estado dele. O login do {provider} neste PC e o uso no terminal continuam como estão.',
  offElsewhereNote: 'Você pode voltar a usá-lo em Configurações → IA.',
  offSwitchNote:
    '“Não usar neste aplicativo” mantém o login do {provider} neste PC e só para este aplicativo. Sair vale para o PC inteiro.',
  actionTurnOff: 'Não usar neste aplicativo',
  actionTurnOn: 'Usar novamente',
  connectOffTitle: '{provider} está desativado neste aplicativo',
  connectOffBody:
    'Clique em “Usar novamente” no cartão do {provider} em Configurações → IA ou escolha outra IA.',
  errOffInApp:
    'O {provider} está desativado neste aplicativo, então nada foi executado. Você pode voltar a usá-lo em Configurações → IA.',
  guideBadgeOff: 'Desativado',
  guidePathAntigravityTitle: 'Uso o Google Antigravity',
  guidePathAntigravityBody:
    'Entre no programa Antigravity do Google com sua conta Google para usar seu plano do Google AI.',
  antigravityCardNote:
    'Funciona no painel de IA e no modo Agente pelo protocolo oficial ACP da CLI do Antigravity. Pelos termos do Google, funcionários e contratados do Google podem ver o que é trocado, e isso pode ser usado para melhorar produtos do Google; por isso, não envie material confidencial. O uso para melhorias é definido nas configurações do Antigravity. Somente para maiores de 18 anos. Ao executar por este aplicativo, nenhum crédito de IA é gasto após atingir o limite do plano.',
  copilotCardNote:
    'Esta conexão está em teste. O modo “Automático” não a escolhe; selecione-a você mesmo para usá-la. Funciona apenas no painel de IA. Cada solicitação gasta os créditos de IA do seu plano do Copilot, e um plano gratuito pode atingir o limite rapidamente. Nos planos individuais, o que você troca pode ser usado para treinar modelos, a menos que você desative isso nas configurações do GitHub; por isso, não envie material confidencial. Se você estiver conectado à GitHub CLI, esse login será usado. Documentos do Google Drive não são enviados por esta conexão.',
  errChatOnly:
    'A conexão do {provider} só funciona no chat de IA. Para esta tarefa, escolha outra IA em Configurações → IA.',
  freeSolarDesc:
    'Até 100 conversas grátis por dia, sem login nem chave de API. Uma tarefa longa pode contar como várias conversas. Só é usado enquanto estiver ligado, e nenhuma outra IA muda para ele sozinha.',
  freeSolarTurnOn: 'Ligar',
  freeSolarTurnOff: 'Desligar',
  freeSolarOn: 'Ligado',
  freeSolarOff: 'Desligado',
  freeSolarStarting: 'Iniciando…',
  freeSolarQuota:
    'Conversas grátis restantes hoje: {remaining}/{limit} (reinicia à meia-noite, horário da Coreia)',
  freeSolarPrivacy:
    'Enquanto estiver ligado, a conversa e o token de uso grátis desta instalação são enviados ao serviço Solar Free. O serviço identifica o país e a rede pelo endereço de conexão. Sem o consentimento opcional, suas conversas não são guardadas.',
  errSolarDaily:
    'As conversas grátis de hoje acabaram. Elas reiniciam à meia-noite, horário da Coreia.',
  errSolarDailyReset: 'As conversas grátis de hoje acabaram. Você poderá usar de novo às {time}.',
  errSolarNetworkDaily:
    'O uso grátis desta rede para hoje acabou. Use outra rede ou tente de novo depois da meia-noite, horário da Coreia.',
  errSolarMonth: 'A cota de Solar Free deste mês acabou. Você poderá usar de novo no mês que vem.',
  errSolarShared:
    'O uso grátis está limitado nesta rede porque hoje foi usado em várias redes. Ele continua funcionando nas redes que você já usou hoje.',
  errSolarTooNew: 'O uso grátis está limitado por um tempo. Tente novamente em algumas horas.',
  errSolarRevoked:
    'A permissão de uso grátis foi retirada. Ligue o Solar Free de novo em Configurações → IA.',
  errSolarRegion:
    'No momento não é possível começar a usar o Solar Free fora da Coreia. Tente mais tarde.',
  errSolarNetwork: 'O Solar Free não pode ser usado nesta rede (nuvem ou hospedagem).',
  errSolarInstallLimit: 'Instalações demais nesta rede começaram o uso grátis. Tente amanhã.',
  errSolarPaused: 'O Solar Free está pausado. Será verificado de novo quando o app iniciar.',
  errSolarInstallsPaused:
    'No momento não é possível começar a usar o Solar Free. Tente mais tarde.',
  errSolarTooLarge: 'O conteúdo é longo demais. Encurte a conversa e tente novamente.',
  errSolarRejected:
    'Não foi possível processar a solicitação. Encurte o conteúdo ou retire as imagens e tente novamente.',
  errSolarFailed: 'Não foi possível processar a solicitação.',
  errSolarUnavailable: 'Ocorreu um erro temporário. Tente novamente em instantes.',
  errSolarUnreachable:
    'Não foi possível conectar ao Solar Free. Verifique sua conexão com a internet.',
  errSolarOffTopic:
    'O Solar Free serve apenas para trabalhar com documentos neste app. Se o pedido era sobre o documento, acrescente “neste documento” e envie de novo.',
  connectFreeSolarTitle: 'O Solar Free está desligado',
  connectFreeSolarBody:
    'Ligue o Solar Free em Configurações → IA para usar na hora, sem login. Você também pode escolher outra IA.',
  freeSolarQuotaLine: 'Restam {remaining} de {limit} conversas grátis hoje',
  freeSolarQuotaTip: 'Restam {remaining} conversas grátis hoje',
  freeSolarStatusOn: 'Conectado',
  freeSolarStatusInUse: 'Conectado · em uso',
  freeSolarStatusOff: 'Não conectado',
  freeSolarBadgeFree: 'Grátis',
  freeSolarBadgeKey: 'Chave própria',
  freeSolarKeyOpen: 'Usar minha própria chave da Upstage',
  freeSolarKeyTitle: 'Chave de API da Upstage',
  freeSolarKeyMake: 'Criar chave',
  freeSolarKeyConnect: 'Conectar',
  freeSolarKeyCost: 'Com sua própria chave da Upstage, sua conta da Upstage é cobrada.',
  freeSolarKeyInUse: 'Sua chave da Upstage · sem limite diário, cobrado na sua conta da Upstage',
  freeSolarKeyDisconnect: 'Desconectar chave',
  freeSolarKeyInvalid: 'Esta chave não pode ser usada. Verifique se copiou a chave inteira.',
  freeSolarKeyNetwork:
    'Não foi possível verificar a chave. Verifique a conexão com a internet e pressione de novo.',
  freeSolarOtherAi: 'Outras configurações de IA',
  freeSolarExhausted:
    'As {limit} conversas do Solar Free de hoje acabaram. Você poderá usar grátis de novo a partir de {time}.',
  freeSolarStartTitle: 'Começar com o Solar Free',
  freeSolarStartBody:
    'Sem chave e sem cadastro, até 100 conversas grátis por dia. Uma tarefa longa pode contar como várias conversas. O que você envia à IA vai para a Upstage; sem o consentimento opcional, suas conversas não são guardadas.',
  guideOtherFreeTitle: 'Conectar outra IA grátis',
  guideOtherFreeBody: 'Conectar OpenRouter ou Google Gemini.',
  freeSolarSectionTitle: 'Usar grátis',
  freeSolarSectionBody:
    'Mesmo sem assinatura, você pode conectar uma IA grátis e usar na hora. Há um limite diário.',
  freeSolarProvidedBy: 'IA grátis oferecida pela Upstage',
  freeSolarOfferTitle: 'Enviar agora com o Solar Free?',
  freeSolarOfferBody:
    'Grátis até 100 conversas por dia, sem login. Uma tarefa longa pode contar como várias conversas. O que você envia vai para a Upstage; sem o consentimento opcional, suas conversas não são guardadas.',
  freeSolarOfferSend: 'Enviar com o Solar Free',
  freeSolarOfferOther: 'Conectar outra IA',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Coleta feita por: Upstage',
  freeSolarNoticeLead:
    'Para oferecer o Solar Free, as seguintes informações são coletadas automaticamente, independentemente do seu consentimento.',
  freeSolarNoticeItems:
    'Itens: informações de conexão (IP), token de instalação do app, registros de uso do serviço\nFinalidade: autenticação do Solar Free, gestão do limite de uso, prevenção de uso indevido\nPeríodo de retenção: 1 ano',
  freeSolarPrivacyPolicy: 'Política de privacidade',
  freeSolarDataLead:
    'Suas conversas só são guardadas se você concordar com os dois itens abaixo. Se não concordar, elas são usadas apenas para gerar as respostas e não são guardadas.',
  freeSolarDataAll: 'Concordar com todos os itens opcionais',
  freeSolarDataUse: '[Opcional] 1. Consentimento para o uso das conversas',
  freeSolarDataUseDetail:
    'Suas conversas (pedidos e respostas) são guardadas e usadas para diagnóstico do serviço, avaliação de modelos e treinamento de modelos.\nPeríodo de retenção: 1 ano\nModelos treinados com elas não são apagados.\nVocê pode recusar o consentimento; recusar não limita o uso do Solar Free.',
  freeSolarDataUseTerms: 'Termos de serviço, artigo 22',
  freeSolarDataPersonal: '[Opcional] 2. Consentimento para a coleta e o uso de dados pessoais',
  freeSolarDataPersonalDetail:
    'Itens: dados pessoais contidos nas suas conversas\nFinalidade: diagnóstico do serviço, avaliação de modelos, treinamento de modelos\nDados pessoais como números de telefone e e-mails são ocultados antes de serem guardados.\nPeríodo de retenção: 1 ano\nVocê pode recusar o consentimento; recusar não limita o uso do Solar Free.',
  freeSolarDataDetails: 'Detalhes',
  freeSolarDataWithdraw:
    'Você pode desligar isso em Configurações a qualquer momento. Depois disso nada mais é guardado, e os dados originais guardados são apagados após 5 dias.',
  freeSolarDataNoDrive:
    'Enquanto o consentimento estiver ligado, os arquivos do Google Drive não são enviados ao Solar Free.',
  freeSolarDataAgreedOn: 'Aceito em {date}',
  freeSolarDataWithdrawn:
    'A partir de agora nada é guardado. Os dados originais guardados serão apagados em 5 dias.',
  freeSolarMinAge:
    'O Solar Free é somente para quem tem 14 anos ou mais. Menores de 14 anos precisam do consentimento do responsável legal.',
  freeSolarTermsName: 'os termos de serviço da Upstage',
  freeSolarTermsPress: 'Ao tocar em [{button}], você concorda com {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
