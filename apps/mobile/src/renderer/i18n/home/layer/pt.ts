import type { zh } from './zh'

export const pt = {
  homeRunSaveAsReceived: 'Este ficheiro foi recebido. Ao guardar, será criado um novo ficheiro.',
  homeRunEditorOffTitle: 'O editor {name} está desativado',
  homeRunEditorOffBody:
    'Ative-o para abrir este arquivo. Você pode desativá-lo de novo nas Configurações.',
  homeRunEditorOffConfirm: 'Ativar e abrir',
  homeRunReceiveTitle: 'Arquivos recebidos',
  homeRunReceiveCount: '{count} arquivos',
  homeRunReceiveClose: 'Fechar arquivos recebidos',
  homeRunReceiveOpen: 'Abrir',
  homeRunReceivePdfOff: 'As ferramentas de PDF estão desativadas',
  homeRunReceivePdfOn: 'Ativar e continuar',
  homeRunNext: 'Avançar',
  homeRunSkip: 'Pular',
  homeHelpAccessTitle: 'Permissões e acesso',
  homeAccessFiles: 'Arquivos',
  homeAccessFilesBody:
    'O app só abre arquivos que você seleciona, compartilha com ele ou acessa em uma pasta vinculada.',
  homeAccessFolders: 'Pastas',
  homeAccessFoldersBody: 'A aba Pastas mostra apenas as pastas que você vincula.',
  homeAccessCamera: 'Câmera',
  homeAccessCameraAndroid:
    'Ao digitalizar com [Documento], o scanner do Google usa a câmera na própria tela. Na primeira vez que você usar [Livro], o GenOffice pede permissão para a câmera. As fotos tiradas não saem do seu dispositivo.',
  homeAccessCameraIos:
    'A câmera é usada quando você digitaliza documentos. O iOS pode pedir permissão para a câmera na primeira vez que você digitalizar. As fotos tiradas não saem do seu dispositivo.',
  homeAccessCameraBody: 'A câmera é usada para digitalizar documentos.',
  homeAccessInternetBody:
    'O app se conecta quando você usa a IA ou abre HTML com conteúdo online. Também pergunta à loja de aplicativos se há uma nova versão; você pode desativar isso nas Configurações.',
  homeAccessInternetAndroid:
    'No Android, o Google pode baixar componentes de digitalização e reconhecimento de texto e recebe dados de uso e diagnóstico. O conteúdo digitalizado fica no seu dispositivo.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Guia de boas-vindas',
  homeRunStart: 'Começar',
  homeRunTipEditButton: 'Para alterar, toque em [Editar]',
  homeRunTipFlowView: 'Para ajustar o texto à tela, toque em [{view}]',
  homeRunTipFirstEdit:
    'Uma cópia de recuperação é criada automaticamente. O original é salvo quando você toca em [Concluir]',
  homeRunTipFirstKeyboard: 'Mude o formato do texto com [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Abra e edite documentos HWP, Word, Excel, PowerPoint, PDF, Markdown e outros em um só app.',
  homeRunDocsTitle: 'Documentos que ele abre',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Leia e edite direto no celular.',
  homeRunDocsPdfTitle: 'PDF: ver, editar, digitalizar',
  homeRunDocsPdfBody: 'Adicione notas e assinaturas, ou digitalize papel em PDF.',
  homeRunDocsMoreTitle: 'Markdown, mapas mentais e mais',
  homeRunDocsMoreBody: 'Também abre texto, HTML e e-books (EPUB).',
  homeRunEditTitle: 'Edite e salve',
  homeRunEditTextTitle: 'Texto e formatação',
  homeRunEditTextBody:
    'Toque em [Editar] para fazer alterações e em [Aa] para mudar o formato do texto.',
  homeRunEditTableTitle: 'Tabelas',
  homeRunEditTableBody: 'Insira ou exclua linhas e colunas, mescle ou divida células.',
  homeRunEditSaveTitle: 'Salvamento',
  homeRunEditSaveBody:
    'Toque em [Concluir] para salvar no arquivo original. Enquanto você edita, uma cópia de recuperação é mantida.',
  homeRunFreeTitle: 'Gratuito',
  homeRunFreeAccount: 'Sem conta',
  homeRunFreeAds: 'Sem anúncios',
  homeRunFreePayment: 'Sem pagamentos',
  homeRunFreeBody:
    'Não há nada para comprar no app. A IA começa desligada; se você ligar, ela usa a sua própria assinatura ou chave.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Todos os documentos do aparelho',
  homeAccessDeviceBody:
    'Se você permitir, o app encontra os documentos do celular e os mostra na aba Pastas, em “{section}”. Os arquivos só são lidos quando você os abre, e a lista fica no celular.',
  homeAccessDeviceNote:
    '[Permitir] abre uma página das configurações do Android. Dá para usar o app sem isso.',
  homeAccessDeviceAllow: 'Permitir',
  homeAccessDeviceGranted: 'Permitido',
  homeAccessFilesBodyDevice:
    'O app abre arquivos que você escolhe, compartilha com ele ou guarda numa pasta vinculada. Com acesso a todos os documentos, também encontra os documentos do celular.',
  homeAccessFoldersBodyDevice:
    'A aba Pastas mostra as pastas que você vincula e, se você permitir, “{section}”.',
  homeRunPermTitle: 'Deixe o app encontrar seus documentos',
  homeRunPermSub: 'Dá para usar o app sem permitir isso.',
  homeRunPermOptional: 'Opcional',
  homeRunPermDeviceBody:
    'Reúne HWP, Word, Excel e PDF do celular em “{section}”, na aba Pastas. Nada sai do celular.',
  homeRunPermFolderBody: 'Deixe uma pasta que você usa muito na aba Pastas.',
  homeRunPermMore:
    'Para ver quando a câmera e a internet são usadas, vá em {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
