import type { zh } from './zh'

export const hi = {
  pdfInkEraserMode: 'मिटाने का तरीका',
  pdfInkEraserModeStroke: 'पूरी रेखाएँ',
  pdfInkEraserModePart: 'हिस्से',
  pdfInkEraserFilter: 'क्या मिटाएँ',
  pdfInkEraserFilterAll: 'सब कुछ',
  pdfInkEraserFilterPen: 'सिर्फ़ पेन',
  pdfInkEraserFilterHighlighter: 'सिर्फ़ हाइलाइटर',
  pdfInkEraserMemoSkipped: 'नोट वाले हाइलाइट को मिटाने के लिए उसे टैप करें',
  pdfInkEraserRepliedWhole: 'जवाब वाली लिखावट हमेशा पूरी हटती है',
} as const satisfies Record<keyof typeof zh, string>
