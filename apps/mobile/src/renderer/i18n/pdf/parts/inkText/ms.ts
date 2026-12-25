import type { zh } from './zh'

export const ms = {
  pdfInkTextHint:
    'Ketik tempat kosong untuk menambah kotak teks. Seret kotak untuk mengalihkannya dan ketik untuk menyuntingnya; ketik teks dokumen untuk mengubahnya di tempat.',
  pdfInkTextResize: 'Seret untuk menukar lebar kotak',
  pdfInkTextRedrawOthers:
    'Kotak teks daripada aplikasi lain dilukis semula dan akan kelihatan sedikit berbeza.',
  pdfInkTextReplied:
    'Kotak teks yang mempunyai balasan tidak boleh diubah teks atau formatnya. Ia hanya boleh dipindahkan atau dipadam.',
} as const satisfies Record<keyof typeof zh, string>
