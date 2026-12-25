import type { zh } from './zh'

export const hi = {
  pdfDropPagesAdded: 'डाले और सहेजे गए पृष्ठ: {n}',
  pdfDropSkipped: 'न डाली जा सकीं फ़ाइलें: {n}',
  pdfDropNone: 'छोड़ी गई फ़ाइलों में कोई ऐसी PDF या चित्र नहीं है जिसे डाला जा सके।',
  pdfDropPwBody: '"{name}" पासवर्ड से सुरक्षित है। इसके पृष्ठ डालने के लिए पासवर्ड दर्ज करें।',
  pdfDropPwSubmit: 'डालें',
} satisfies Record<keyof typeof zh, string>
