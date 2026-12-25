import type { zh } from './zh'

export const pt = {
  inkPen: 'Caneta',
  inkPenHint:
    'Escreva com caneta. Em ▾ escolha caneta-tinteiro ou esferográfica, espessura e cor. A caneta-tinteiro segue a pressão de uma mesa digitalizadora',
  inkPenMenu: 'Tipo, espessura e cor da caneta',
  inkFountain: 'Caneta-tinteiro',
  inkBallpoint: 'Esferográfica',
  inkKind: 'Tipo',
  inkWidth: 'Espessura',
  inkColor: 'Cor',
  inkHighlighter: 'Marca-texto à mão',
  inkHighlighterHint:
    'Trace à mão uma linha translúcida que não se prende ao texto. Pare um instante no fim para deixá-la reta. Clique com o botão direito para cor e espessura',
  inkTextBox: 'Caixa de texto de anotação',
  inkTextBoxHint:
    'Adiciona texto como caixa de texto de anotação. Outros apps de PDF a mostram como anotação, e o texto do documento não muda',
  inkEraser: 'Borracha',
  inkEraserHint:
    'Borracha — também apaga escrita, formas e marcações salvas. Assinaturas e marcações com nota não são apagadas',
  inkTextPlaceholder: 'Digite o texto',
  inkTextDone: 'Concluir',
  inkTextBold: 'Negrito',
  inkTextFont: 'Fonte',
  inkTextSize: 'Tamanho',
  inkTextColor: 'Cor do texto',
  inkSelectSaved: 'Clique para selecionar',
  inkTextUndrawable: 'Esta fonte não tem alguns caracteres. Escolha outra fonte ou remova-os.',
  inkRedrawOthers: 'A escrita feita em outros apps ficará com aparência um pouco diferente.',
  inkMemoSkip: 'Para remover uma marcação com nota, clique nela e exclua.',
  inkLocked: 'Esta anotação está bloqueada e não pode ser alterada.',
  inkRepliedWhole: 'A escrita com respostas é sempre excluída inteira.',
  inkRewriteSkipped:
    'Não foi possível salvar as alterações de escrita na página {pages}; elas ficaram como estavam',
  inkTextBoxSkipped: 'Não foi possível salvar as caixas de texto de anotação na página {pages}',
  inkMarginSkipped: 'Não foi possível salvar as alterações de margem na página {pages}',
  inkMoveSkipped: 'Não foi possível salvar a movimentação de anotações na página {pages}',
  inkTextEdit: 'Editar texto',
  inkTextBoxReplied:
    'Uma caixa de texto com respostas não pode ter o texto ou o formato alterados. Só é possível movê-la ou excluí-la.',
  inkTextBoxTarget:
    'Clique para selecionar · arraste para mover · clique duas vezes para editar o texto',
  inkTextBoxResize: 'Arraste para alterar a largura da caixa',
  inkColorBlack: 'Preto',
  inkColorBlue: 'Azul',
  inkColorRed: 'Vermelho',
  inkColorGreen: 'Verde',
  inkColorYellow: 'Amarelo',
  inkColorPink: 'Rosa',
  inkColorOrange: 'Laranja',
  inkEngineLoading:
    'As ferramentas de escrita à mão ainda estão sendo preparadas. Tente novamente em instantes.',
} satisfies Record<keyof typeof zh, string>
