import type { zh } from './zh'

export const tr = {
  homeFolderListLabel: 'Bağlı klasörler',
  homeFolderEmptyTitle: 'Henüz bağlı klasör yok',
  homeFolderEmptyBody:
    'Sık kullandığınız bir klasörü bağlayın; içindeki belgeler ve resimler hemen burada görünür.',
  homeFolderLink: 'Klasör ekle',
  homeFolderRelink: 'Yeniden bağla',
  homeFolderRelinkNamed: '{name} klasörünü yeniden bağla',
  homeFolderOk: 'Bağlı',
  homeFolderLostRevoked: 'Bu klasörün izni kayboldu. Yeniden bağlayın.',
  homeFolderLostMissing: 'Bu klasör bulunamadı. Taşıdıysanız veya sildiyseniz yeniden bağlayın.',
  homeFolderLost: 'Klasöre erişilemiyor. Klasörü yeniden bağlayın.',
  homeFolderMenu: '{name} menüsü',
  homeFolderRemove: 'Kaldır',
  homeFolderRemoveTitle: '"{name}" klasörü kaldırılsın mı?',
  homeFolderRemoveBody:
    'Bu klasördeki dosyalara ait {count} son kullanılan ve sık kullanılan kaydı da kaldırılacak. Dosyaların kendisi silinmez.',
  homeFolderRemoved: 'Klasör kaldırıldı.',
  homeFolderBack: 'Üst klasöre',
  homeFolderPath: 'Geçerli klasör',
  homeFolderSubfolder: 'Klasör',
  homeFolderInsideEmpty: 'Bu klasörde açılabilecek belge veya resim yok.',
  homeDeviceDocsTitle: 'Bu cihazdaki belgeler',
  homeDeviceDocsRowMeta: 'Telefondaki tüm belgeler tek listede',
  homeDeviceDocsAskBody:
    'Bu telefondaki HWP, Word, Excel, PDF ve diğer belgeleri kendiliğinden bulur ve burada toplar.',
  homeDeviceDocsAskPrivacy:
    'Bir belge yalnızca siz açtığınızda okunur ve hiçbir yere gönderilmez. İzin vermeseniz de her şey eskisi gibi çalışır.',
  homeDeviceDocsAllow: 'İzin ver',
  homeDeviceDocsAllowHint:
    'Açılan ayarlar sayfasında bu uygulama için tüm dosyalara erişimi açın, sonra geri dönün.',
  homeDeviceDocsNotGranted: 'Henüz izin verilmedi. Gerektiğinde yeniden dokunun.',
  homeDeviceDocsBack: 'Klasörlere dön',
  homeDeviceDocsLoading: 'Belgeler aranıyor',
  homeDeviceDocsFailed: 'Belge listesi alınamadı.',
  homeDeviceDocsRetry: 'Yeniden ara',
  homeDeviceDocsEmpty: 'Bu cihazda açılabilecek belge bulunamadı.',
  homeDeviceDocsSearch: 'Belge adına göre ara',
  homeDeviceDocsKinds: 'Belge türü',
  homeDeviceDocsKindAll: 'Tümü',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Diğer',
  homeDeviceDocsCount: '{count} belge',
  homeDeviceDocsNoMatch: 'Eşleşen belge yok.',
  homeDeviceDocsMore: '{count} tane daha göster',
  homeDeviceDocsOpenFailed:
    'Belge açılamadı. Silinmiş olabilir ya da tüm dosyalara erişim kapalı olabilir.',
} as const satisfies Record<keyof typeof zh, string>
