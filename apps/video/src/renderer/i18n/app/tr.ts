import type { zh } from './zh'

export const tr = {
  appName: 'Video',
  untitled: 'Yeni Video',
  loading: 'Video düzenleyici açılıyor…',
  failEditor: 'Video düzenleyici başlatılamadı.',
  btnRetry: 'Yeniden dene',
  menuOpenProject: 'Video Projesi Aç…',
  menuUpdate: 'Video düzenleyiciyi güncelle…',
  menuExport: 'MP4 Olarak Dışa Aktar…',
  exportFailed: 'Dışa aktarılamadı: {error}',
  exporting: 'Dışa aktarılıyor… %{percent}',
  exportDone: '{name} olarak kaydedildi.',
  exportShow: 'Klasörde göster',
  btnCancel: 'İptal',
  btnClose: 'Kapat',
  speechAskTitle: 'Konuşmadan altyazı yapılsın mı?',
  speechAsk:
    'Konuşma modelinin ({size} MB) bir kez indirilmesi gerekir. Ses yalnızca bu bilgisayarda işlenir ve hiçbir yere gönderilmez.',
  speechGet: 'İndir',
  speechGetting: 'Konuşma modeli indiriliyor… %{percent}',
  speechHearing: 'Konuşma yazıya dökülüyor… %{percent}',
  speechNoModel: 'Konuşmadan altyazı yapmak için konuşma modelinin indirilmesi gerekir.',
  speechGetFailed:
    'Konuşma modeli indirilemedi. İnternet bağlantısını kontrol edip yeniden deneyin.',
  speechFailed: 'Konuşma yazıya dökülemedi. Yeniden deneyin.',
  speechStopped: 'Yazıya dökme durduruldu.',
  speechRemove: 'Konuşma Modelini Sil…',
  speechRemoveAsk:
    'Konuşma modeli ({size} MB) silinsin mi? Yapılmış altyazılar olduğu gibi kalır. Konuşmadan yeniden altyazı yaptığınızda tekrar indirilir.',
  speechRemoveYes: 'Sil',
  speechNone: 'İndirilmiş bir konuşma modeli yok.',
  musicDip: 'Konuşurken müziği kıs',
  musicNone: 'Bu videoda uygulamanın uyarladığı müzik yok.',
  musicNoSpeech: 'Konuşma içeren klip yok, bu yüzden müziğin kısılacağı bir yer yok.',
  musicDipFailed: 'Konuşma sırasında müzik kısılamadı. {reason}',
  musicStepChanged:
    'Video o zamandan beri değişti, bu yüzden bu adım geri alınamaz veya yinelenemez.',
} satisfies Record<keyof typeof zh, string>
