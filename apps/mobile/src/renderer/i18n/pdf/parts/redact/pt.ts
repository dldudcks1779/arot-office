import type { zh } from './zh'

export const pt = {
  pdfRedactTitle: 'Ocultação permanente',
  pdfRedactModeGroup: 'Modo de ocultação',
  pdfRedactModeText: 'Texto',
  pdfRedactModeRect: 'Caixa',
  pdfRedactModeFind: 'Localizar',
  pdfRedactCount: '{count} marcada(s)',
  pdfRedactCountEmpty: 'Nenhuma marca',
  pdfRedactClearAll: 'Limpar tudo',
  pdfRedactApply: 'Aplicar',
  pdfRedactClose: 'Fechar ocultação',
  pdfRedactMarkAction: 'Marcar para ocultar',
  pdfRedactDeleteMark: 'Remover marca',
  pdfRedactMarkLabel: 'Marca de ocultação {index}',
  pdfRedactResizeCorner: 'Redimensionar área',
  pdfRedactTooSmall: 'Desenhe uma área um pouco maior.',
  pdfRedactNoTextOnPage: 'Esta página não tem texto selecionável. Desenhe uma caixa para ocultar.',
  pdfRedactCapReached:
    'Até 500 áreas podem ser aplicadas por vez. Aplique as primeiras 500 e continue depois.',
  pdfRedactStructureBlocked:
    'Não é possível alterar a estrutura das páginas com marcas de ocultação pendentes.',
  pdfRedactFindTitle: 'Localizar e ocultar tudo',
  pdfRedactFindPlaceholder: 'Digite o texto a ocultar',
  pdfRedactFindRun: 'Localizar',
  pdfRedactFindMatchCase: 'Maiúsculas/minúsculas',
  pdfRedactFindWholeWord: 'Palavra inteira',
  pdfRedactFindScanning: 'Pesquisando documento… ({scanned}/{total})',
  pdfRedactFindStop: 'Parar',
  pdfRedactFindEmptyQuery: 'Digite um texto para pesquisar em todo o documento.',
  pdfRedactFindNoHits: 'Nenhum texto correspondente encontrado.',
  pdfRedactFindNoTextLayer:
    'Este documento não possui camada de texto. Desenhe caixas diretamente.',
  pdfRedactFindSwitchRect: 'Ocultar com caixa',
  pdfRedactFindPageHeader: 'Página {page}',
  pdfRedactFindSelectAll: 'Selecionar tudo',
  pdfRedactFindMarkSelected: 'Marcar {count} selecionada(s)',
  pdfRedactFindMarkAll: 'Marcar tudo ({count})',
  pdfRedactSaveFirstTitle: 'Salvar outras edições primeiro?',
  pdfRedactSaveFirstBody:
    'Salve suas outras edições pendentes antes de aplicar a ocultação permanente.',
  pdfRedactSaveFirstConfirm: 'Salvar e continuar',
  pdfRedactConfirmTitle: 'Aplicar ocultação permanente',
  pdfRedactConfirmSummary: 'Remover permanentemente {count} área(s) em {pages} página(s).',
  pdfRedactConfirmIrreversible:
    'Após aplicar, texto, imagens e anotações nas áreas marcadas são apagados permanentemente e não podem ser recuperados.',
  pdfRedactConfirmResidualGeneral:
    'Propriedades do documento (título, autor), marcadores e anexos não são removidos pela ocultação por área.',
  pdfRedactConfirmResidualFound: 'Aviso: “{term}” ainda aparece em: {channels}.',
  pdfRedactConfirmAttachments: 'Este documento contém {count} anexo(s) que não serão removidos.',
  pdfRedactConfirmSaveNew:
    'O arquivo original permanece intacto. Um novo arquivo ({name}) será salvo e aberto.',
  pdfRedactConfirmSaveInPlace:
    'As alterações serão aplicadas diretamente nesta cópia e não poderão ser desfeitas.',
  pdfRedactConfirmApply: 'Aplicar ocultação',
  pdfRedactChannelTitle: 'título do documento',
  pdfRedactChannelAuthor: 'autor',
  pdfRedactChannelSubject: 'assunto',
  pdfRedactChannelKeywords: 'palavras-chave',
  pdfRedactChannelCreator: 'criador',
  pdfRedactChannelProducer: 'produtor',
  pdfRedactChannelXmp: 'metadados XMP',
  pdfRedactChannelOutline: 'marcadores',
  pdfRedactProgressTitle: 'Aplicando ocultação permanente',
  pdfRedactStageChecking: 'Verificando arquivo…',
  pdfRedactStageApplying: 'Removendo conteúdo…',
  pdfRedactStageSaving: 'Salvando arquivo…',
  pdfRedactAppliedNew: 'Ocultação permanente aplicada e salva como novo arquivo.',
  pdfRedactAppliedCopy: 'Ocultação permanente aplicada a esta cópia.',
  pdfRedactErrFormField:
    'Não é possível ocultar sobre campos de formulário. Use primeiro [⋯] › Salvar como › “Achatar na página”.',
  pdfRedactErrSharedImage:
    'Por segurança, a ocultação sobre uma imagem compartilhada foi bloqueada.',
  pdfRedactErrFormXObject:
    'Conteúdo em grupo de imagem especial não pode ser removido com segurança.',
  pdfRedactErrOom:
    'Memória insuficiente no dispositivo. Feche outros apps ou oculte menos áreas por vez.',
  pdfRedactErrFailed:
    'Não foi possível aplicar a ocultação permanente. O arquivo original e as marcas permanecem intactos.',
  pdfRedactLeaveTitle: 'Descartar marcas e sair?',
  pdfRedactLeaveBody:
    'Há {count} marca(s) não aplicada(s). Sair agora manterá o conteúdo original intacto.',
  pdfRedactLeaveContinue: 'Continuar marcando',
  pdfRedactLeaveDiscard: 'Descartar e sair',
  pdfRedactErrSameTarget:
    'Não é possível sobrescrever o arquivo original. Escolha outro nome de arquivo.',
  pdfRedactSaveStructureFirst:
    'Há alterações na estrutura de páginas não salvas. Salve-as antes de iniciar a ocultação permanente.',
  pdfRedactMarksClearedAfterStructureSave:
    'A estrutura de páginas mudou e as marcações anteriores foram limpas. Marque as áreas novamente.',
  pdfRedactFindSkipped:
    '{count} ocorrência(s) não puderam ser cobertas automaticamente e foram excluídas. Oculte-as usando uma caixa.',
  pdfRedactPostCheckResidual:
    'Aviso: o texto marcado para ocultação (“{terms}”) ainda aparece na(s) página(s). Verifique e oculte com uma caixa.',
} as const satisfies Record<keyof typeof zh, string>
