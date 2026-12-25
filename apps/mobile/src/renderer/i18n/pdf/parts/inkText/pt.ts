import type { zh } from './zh'

export const pt = {
  pdfInkTextHint:
    'Toque num espaço vazio para adicionar uma caixa de texto. Arraste a caixa para movê-la e toque nela para editar; toque no texto do documento para alterá-lo no lugar.',
  pdfInkTextResize: 'Arraste para alterar a largura da caixa',
  pdfInkTextRedrawOthers:
    'Caixas de texto criadas em outros apps são redesenhadas e ficarão com aparência um pouco diferente.',
  pdfInkTextReplied:
    'Uma caixa de texto com respostas não pode ter o texto ou o formato alterados. Só é possível movê-la ou excluí-la.',
} as const satisfies Record<keyof typeof zh, string>
