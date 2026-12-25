import type { zh } from './zh'

export const fr = {
  imagePagesAdded: 'Pages ajoutées à partir d’images et enregistrées : {n}',
  imagePagesSkipped: 'Images illisibles non ajoutées : {n}',
  imagePagesNone:
    'Aucun des fichiers déposés n’est une image utilisable comme page (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
