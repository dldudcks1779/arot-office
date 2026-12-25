import type { zh } from './zh'

export const pt = {
  pdfDropPagesAdded: 'Páginas inseridas e salvas: {n}',
  pdfDropSkipped: 'Arquivos que não puderam ser inseridos: {n}',
  pdfDropNone: 'Nenhum dos arquivos soltos é um PDF ou imagem que possa ser inserido.',
  pdfDropPwBody: '"{name}" está protegido por senha. Digite a senha para inserir as páginas.',
  pdfDropPwSubmit: 'Inserir',
} satisfies Record<keyof typeof zh, string>
