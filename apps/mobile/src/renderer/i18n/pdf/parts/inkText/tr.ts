import type { zh } from './zh'

export const tr = {
  pdfInkTextHint:
    'Metin kutusu eklemek için boş bir yere dokunun. Kutuyu taşımak için sürükleyin, düzenlemek için dokunun; belge metnine dokunarak onu yerinde değiştirin.',
  pdfInkTextResize: 'Kutu genişliğini değiştirmek için sürükleyin',
  pdfInkTextRedrawOthers:
    'Başka uygulamalarda oluşturulan metin kutuları yeniden çizilir ve biraz farklı görünür.',
  pdfInkTextReplied:
    'Yanıtı olan bir metin kutusunun metni veya biçimi değiştirilemez. Yalnızca taşınabilir veya silinebilir.',
} as const satisfies Record<keyof typeof zh, string>
