import type { zh } from './zh'

export const hi = {
  pdfDrawFirstHint: 'एक उंगली से ड्रॉ करें, दो उंगलियों से स्क्रीन खिसकाएँ',
  pdfDrawColorRed: 'लाल',
  pdfDrawColorYellow: 'पीला',
  pdfDrawColorGreen: 'हरा',
  pdfDrawColorBlue: 'नीला',
  pdfDrawColorBlack: 'काला',
  pdfDrawRefused: 'अभी नहीं बना सकते। थोड़ी देर बाद फिर से कोशिश करें।',
} as const satisfies Record<keyof typeof zh, string>
