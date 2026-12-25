import type { zh } from './zh'

export const tr = {
  scanHomeActionDocument: 'Belge',
  scanHomeActionBook: 'Kitap',
  scanHomeActionPhotos: 'Fotoğraflardan içe aktar',
  scanHomeDraftsHeading: 'Devam eden taramalar',
  scanHomeDraftPages: '{n} sayfa',
  scanHomeDraftExported: 'Dışa aktarıldı',
  scanHomeDraftMenu: '{name} menüsü',
  scanHomeDraftDelete: 'Sil',
  scanHomeDraftDeleteConfirm: '"{name}" kalıcı olarak silinsin mi? Bu işlem geri alınamaz.',
  scanHomeDraftDeletedToast: 'Tarama paketi silindi.',
  scanHomeEmptyTitle: 'Devam eden tarama yok.',
  scanHomeEmptyBody:
    'Yukarıdan belge taramaya başlayın veya fotoğraf içe aktarın; çalışmanız burada kalır.',
  scanHomeMlKitDeclinedHint:
    'Google tarayıcı bildirimi reddedildi: Belge fotoğraf içe aktarır ve metin tanıma kapalıdır.',
  scanStorageTitle: 'Devam eden taramalar',
  scanStorageSummary: '{count} paket · {size}',
  scanStorageDeleteAll: 'Tümünü sil',
  scanStorageDeleteAllAria: 'Devam eden tüm taramaları sil',
  scanStorageDeleteAllTitle: 'Devam eden tüm taramalar silinsin mi?',
  scanStorageDeleteAllBody:
    'Kayıtlı {count} tarama paketini ({size}) kalıcı olarak siler. Bu işlem geri alınamaz.',
  scanShortcutDisabledToast: 'Belge taramayı kullanmak için Ayarlar’da PDF araçlarını açın.',
  scanHomeDraftDeleteBusy: 'Açık olan veya çekim yapılan tarama grubu silinemez.',
  scanStorageDeleteAllPartial: '{size} boşaltıldı. Kullanımdaki {remaining} tarama grubu korundu.',
  scanStorageDeleteAllBusy: 'Şu anda kullanımda olan {remaining} tarama grubu silinemez.',
} as const satisfies Record<keyof typeof zh, string>
