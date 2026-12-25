import type { zh } from './zh'

export const tr = {
  pdfRedactTitle: 'Kalıcı karartma',
  pdfRedactModeGroup: 'Karartma yöntemi',
  pdfRedactModeText: 'Metin',
  pdfRedactModeRect: 'Kutu',
  pdfRedactModeFind: 'Bul',
  pdfRedactCount: '{count} işaretli',
  pdfRedactCountEmpty: 'İşaret yok',
  pdfRedactClearAll: 'Tümünü temizle',
  pdfRedactApply: 'Uygula',
  pdfRedactClose: 'Karartmayı kapat',
  pdfRedactMarkAction: 'Karartmak için işaretle',
  pdfRedactDeleteMark: 'İşareti kaldır',
  pdfRedactMarkLabel: 'Karartma işareti {index}',
  pdfRedactResizeCorner: 'Alanı yeniden boyutlandır',
  pdfRedactTooSmall: 'Karartmak için biraz daha büyük bir alan çizin.',
  pdfRedactNoTextOnPage: 'Bu sayfada seçilebilir metin yok. Bunun yerine kutu çizerek karartın.',
  pdfRedactCapReached:
    'Tek seferde en fazla 500 alan uygulanabilir. Önce ilk 500 işareti uygulayıp kalanla devam edin.',
  pdfRedactStructureBlocked:
    'Bekleyen karartma işaretleri varken sayfa yapısı değiştirilemez. Önce uygulayın veya temizleyin.',
  pdfRedactFindTitle: 'Bul ve tümünü karart',
  pdfRedactFindPlaceholder: 'Karartılacak metni girin',
  pdfRedactFindRun: 'Ara',
  pdfRedactFindMatchCase: 'Büyük/küçük harf',
  pdfRedactFindWholeWord: 'Tam sözcük',
  pdfRedactFindScanning: 'Belgede aranıyor… ({scanned}/{total})',
  pdfRedactFindStop: 'Durdur',
  pdfRedactFindEmptyQuery: 'Tüm belgede aramak için metin girin.',
  pdfRedactFindNoHits: 'Eşleşen metin bulunamadı.',
  pdfRedactFindNoTextLayer:
    'Bu belgede aranabilir metin katmanı yok. Doğrudan kutu çizerek karartın.',
  pdfRedactFindSwitchRect: 'Kutu ile karart',
  pdfRedactFindPageHeader: 'Sayfa {page}',
  pdfRedactFindSelectAll: 'Tümünü seç',
  pdfRedactFindMarkSelected: 'Seçili {count} öğeyi işaretle',
  pdfRedactFindMarkAll: 'Tümünü işaretle ({count})',
  pdfRedactSaveFirstTitle: 'Diğer düzenlemeler önce kaydedilsin mi?',
  pdfRedactSaveFirstBody:
    'Kalıcı karartma uygulamadan önce bekleyen diğer değişiklikleri kaydetmelisiniz.',
  pdfRedactSaveFirstConfirm: 'Kaydet ve devam et',
  pdfRedactConfirmTitle: 'Kalıcı karartmayı uygula',
  pdfRedactConfirmSummary: '{pages} sayfadaki {count} alan kalıcı olarak silinecek.',
  pdfRedactConfirmIrreversible:
    'Uygulandığında işaretli alanlardaki metin, görsel ve açıklamalar dosyadan kalıcı olarak silinir ve geri alınamaz.',
  pdfRedactConfirmResidualGeneral:
    'Belge özellikleri (başlık, yazar), yer imleri ve eklerdeki metinler alan karartmayla silinmez.',
  pdfRedactConfirmResidualFound: 'Uyarı: “{term}” şu alanlarda hâlâ bulunuyor: {channels}.',
  pdfRedactConfirmAttachments: 'Bu belgede silinmeyecek {count} ek dosya bulunuyor.',
  pdfRedactConfirmSaveNew: 'Özgün dosya korunur. Yeni bir dosya ({name}) kaydedilip açılır.',
  pdfRedactConfirmSaveInPlace:
    'Değişiklikler doğrudan bu karartılmış kopyaya uygulanır ve geri alınamaz.',
  pdfRedactConfirmApply: 'Kalıcı karartmayı uygula',
  pdfRedactChannelTitle: 'belge başlığı',
  pdfRedactChannelAuthor: 'yazar',
  pdfRedactChannelSubject: 'konu',
  pdfRedactChannelKeywords: 'anahtar sözcükler',
  pdfRedactChannelCreator: 'oluşturan uygulama',
  pdfRedactChannelProducer: 'PDF aracı',
  pdfRedactChannelXmp: 'XMP üst verisi',
  pdfRedactChannelOutline: 'yer imleri',
  pdfRedactProgressTitle: 'Kalıcı karartma uygulanıyor',
  pdfRedactStageChecking: 'Dosya denetleniyor…',
  pdfRedactStageApplying: 'İçerik kalıcı olarak siliniyor…',
  pdfRedactStageSaving: 'Dosya kaydediliyor…',
  pdfRedactAppliedNew: 'Kalıcı karartma uygulandı ve yeni dosya olarak kaydedildi.',
  pdfRedactAppliedCopy: 'Kalıcı karartma bu kopyaya uygulandı.',
  pdfRedactErrFormField:
    'Form alanları karartılamaz. Önce [⋯] › Farklı kaydet › “Sayfaya düzleştir” ile kopya oluşturun.',
  pdfRedactErrSharedImage:
    'Birden çok yerde paylaşılan görsel üzerinde karartma güvenlik nedeniyle engellendi.',
  pdfRedactErrFormXObject: 'Özel görsel grubundaki içerik güvenle silinemediği için durduruldu.',
  pdfRedactErrOom:
    'Cihaz belleği yetersiz. Diğer uygulamaları kapatın veya daha az alanı tek seferde karartın.',
  pdfRedactErrFailed: 'Kalıcı karartma uygulanamadı. Özgün dosya ve işaretler korundu.',
  pdfRedactLeaveTitle: 'İşaretler silinip çıkılsın mı?',
  pdfRedactLeaveBody:
    'Uygulanmamış {count} karartma işareti var. Şimdi çıkarsanız özgün içerik kalır.',
  pdfRedactLeaveContinue: 'İşaretlemeye devam et',
  pdfRedactLeaveDiscard: 'Sil ve çık',
  pdfRedactErrSameTarget: 'Orijinal dosya üzerine yazılamaz. Lütfen farklı bir dosya adı seçin.',
  pdfRedactSaveStructureFirst:
    'Kaydedilmemiş sayfa yapısı değişiklikleri var. Kalıcı karartmayı başlatmadan önce bunları kaydedin.',
  pdfRedactMarksClearedAfterStructureSave:
    'Sayfa yapısı değiştiği için önceki karartma işaretleri temizlendi. Lütfen alanları yeniden işaretleyin.',
  pdfRedactFindSkipped:
    'Otomatik olarak kaplanamayan {count} eşleşme listeden çıkarıldı. Lütfen bunları kutuyla manuel karartın.',
  pdfRedactPostCheckResidual:
    'Uyarı: Karartmak için işaretlenen metin (“{terms}”) sayfada hâlâ görünüyor. Lütfen kontrol edip kutuyla karartın.',
} as const satisfies Record<keyof typeof zh, string>
