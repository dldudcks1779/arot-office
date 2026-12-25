import type { zh } from './zh'

export const pt = {
  imagePagesAdded: 'Páginas adicionadas a partir de imagens e salvas: {n}',
  imagePagesSkipped: 'Imagens ilegíveis deixadas de fora: {n}',
  imagePagesNone:
    'Nenhum dos arquivos soltos é uma imagem que possa virar página (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
