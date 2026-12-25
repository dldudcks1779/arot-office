import type { zh } from './zh'

export const tr = {
  scanBookTabSource: 'Kaynak',
  scanBookKindLabel: 'İşleme türü',
  scanBookKindDocument: 'Belge',
  scanBookKindBook: 'Kitap',
  scanBookLayoutLabel: 'Sayfa düzeni',
  scanBookLayoutSingle: 'Tek sayfa',
  scanBookLayoutSpread: 'İki sayfa',
  scanBookOrderLabel: 'Sayfa sırası',
  scanBookOrderLeftFirst: 'Önce sol',
  scanBookOrderRightFirst: 'Önce sağ',
  scanBookFingerTitle: 'Parmak silme',
  scanBookFingerHint: 'Sayfa kenarlarını tutan parmakları temizler.',
  scanBookSplitLabel: 'Ayırma çizgisi',
  scanBookSplitAdjust: 'Ayırma çizgisini ayarla',
  scanBookSplitApply: 'Çizgiyi uygula',
  scanBookSplitReset: 'Ortala',
  scanBookSplitHandleTop: 'Üst ayırma çizgisi tutamacı',
  scanBookSplitHandleCenter: 'Orta ayırma çizgisi tutamacı',
  scanBookSplitHandleBottom: 'Alt ayırma çizgisi tutamacı',
  scanBookErrPermissionDenied:
    'Kamera izni gerekiyor. Lütfen cihaz ayarlarından kamera erişimine izin verin.',
} as const satisfies Record<keyof typeof zh, string>
