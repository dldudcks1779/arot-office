import type { zh } from './zh'

export const fr = {
  pdfDropPagesAdded: 'Pages insérées et enregistrées : {n}',
  pdfDropSkipped: 'Fichiers non insérés : {n}',
  pdfDropNone: 'Aucun des fichiers déposés n’est un PDF ou une image pouvant être inséré.',
  pdfDropPwBody:
    '« {name} » est protégé par un mot de passe. Saisissez le mot de passe pour insérer ses pages.',
  pdfDropPwSubmit: 'Insérer',
} satisfies Record<keyof typeof zh, string>
