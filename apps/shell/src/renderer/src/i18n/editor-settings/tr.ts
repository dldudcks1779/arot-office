import type { zh } from './zh'

export const tr = {
  sectionDesc:
    'Kapattığınız düzenleyiciler yeni belge listelerinden çıkar; dosyalarından birini açarken düzenleyicinin açılıp açılmayacağı sorulur. Açık belgeler açık kalır.',
  aiOffKeeps:
    'AI’yi kapatmak oturumları, anahtarları, becerileri ve ayarları silmez; yeniden açınca her şey geri gelir. Terminal komutları ve MCP çalışmaya devam eder.',
  aiOffAsk: 'Çalışan AI işleri: {count}. Durdurup AI’yi kapatalım mı?',
  aiOffStop: 'Durdur ve kapat',
  aiOffCancel: 'İptal',
  saveFailed: 'Değiştirilemedi. Yeniden deneyin.',
  videoName: 'Video düzenleyici',
  videoNone:
    'Videoları kesin, altyazı ekleyin ve MP4 olarak kaydedin. Yalnızca gerekirse ekleyin (yaklaşık {size} MB indirilir).',
  videoOutdated:
    'Bu sürüm için yeniden indirme gerekiyor (yaklaşık {size} MB). Videolarınız korunur.',
  videoAdd: 'Ekle',
  videoAddFile: 'Dosyadan ekle…',
  videoUpdate: 'Güncelle',
  videoGetting: 'İndiriliyor %{percent}',
  videoUnpacking: 'Yükleniyor %{percent}',
  videoReady: 'Eklendi. Sekme çubuğundaki + ile yeni video oluşturun ({size} MB kullanıyor).',
  videoRemove: 'Sil',
  videoRemoving: 'Siliniyor…',
  videoRemoveAsk: 'Video düzenleyici silinsin mi? Videolarınız korunur.',
  videoFailedDownload: 'İndirilemedi. İnternet bağlantınızı denetleyip yeniden deneyin.',
  videoFailedFile: 'Bu dosya bu sürüme ait değil.',
  videoFailedDisk: 'Kaydedilemedi. Diskteki boş alanı denetleyin.',
  videoFailedOpen: 'Önce açık olan tüm video sekmelerini kapatın, sonra silin.',
  videoFailedRemove: 'Bazı dosyalar silinemedi. Uygulamayı yeniden başlatıp tekrar deneyin.',
} satisfies Record<keyof typeof zh, string>
