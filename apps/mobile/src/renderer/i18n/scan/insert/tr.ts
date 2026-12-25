import type { zh } from './zh'

export const tr = {
  scanInsertEntry: 'Tara ve ekle',
  scanInsertTitle: 'Tara ve ekle',
  scanInsertStartHint:
    'Taranan sayfalar bu PDF’ye eklenir ve kapatıldığında geçici tarama silinir.',
  scanInsertAction: 'Ekle',
  scanInsertPageSizeHint:
    'Eklenen sayfalar önceki sayfanın boyutuna uyar (başa eklendiğinde sonraki sayfanın).',
  scanInsertSheetCount: '{n} taranan sayfa ekle.',
  scanInsertPreparing: 'Taranan sayfalar hazırlanıyor…',
  scanInsertFailed: 'Taranan sayfalar eklenemedi.',
} as const satisfies Record<keyof typeof zh, string>
