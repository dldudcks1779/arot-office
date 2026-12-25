import type { zh } from './zh'

export const hi = {
  imagePagesAdded: 'चित्रों से जोड़े और सहेजे गए पृष्ठ: {n}',
  imagePagesSkipped: 'न पढ़े जा सकने वाले चित्र छोड़े गए: {n}',
  imagePagesNone:
    'छोड़ी गई फ़ाइलों में कोई ऐसा चित्र नहीं है जिसे पृष्ठ बनाया जा सके (JPG, PNG, WebP, GIF, BMP)।',
} satisfies Record<keyof typeof zh, string>
