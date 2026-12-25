import type { zh } from './zh'

export const hi = {
  pdfInkZoomBar: 'बड़ा करके लिखने के टूल',
  pdfInkZoomTitle: 'बड़ा करके लिखें · {zoom}×',
  pdfInkZoomStrip: 'लिखने की पट्टी। यहाँ जो लिखेंगे, वह पेज के बॉक्स में छोटा होकर जाएगा',
  pdfInkZoomBox: 'बड़ा किया गया बॉक्स, हटाने के लिए खींचें',
  pdfInkZoomResize: 'बॉक्स का आकार बदलें',
  pdfInkZoomNext: 'अगली जगह',
  pdfInkZoomClose: 'बड़ा करके लिखना बंद करें',
} as const satisfies Record<keyof typeof zh, string>
