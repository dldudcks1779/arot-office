import type { zh } from './zh'

export const tr = {
  recordingName: 'Ses kaydı {when}',
  noteFiles: 'Sesli notlar',
  dlgSaveTitle: 'Sesli notu kaydet',
  dlgPickModel: 'Konuşma modeli dosyası seç',
  modelFiles: 'Konuşma modelleri',
  dlgOpenSound: 'Ses dosyası aç',
  soundFiles: 'Ses dosyaları',
  allFiles: 'Tüm dosyalar',

  dlgMakeTitle: 'Belge oluştur',
  filesHwp: 'HWP belgeleri',
  filesWord: 'Word belgeleri',
  filesExcel: 'Excel çalışma kitapları',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Metin',
  filesSubtitles: 'Altyazılar',
  replaceMsg: '“{name}” zaten var. Değiştirilsin mi?',
  replaceDetail: 'O dosyanın şimdiki içeriği kaybolur.',
  openNow: 'O dosya şu anda açık. Başka bir ad seçin.',
  failMake: 'Oluşturulamadı. Not eskisi gibi. Başka bir ad veya başka bir yer deneyin.',

  btnSave: 'Kaydet',
  btnDontSave: 'Kaydetme',
  btnCancel: 'İptal',
  btnLater: 'Daha sonra',
  btnDiscard: 'Sil',
  btnDelete: 'Sil',
  btnReplace: 'Değiştir',
  btnKeepRecording: 'Kaydı sürdür',
  btnFinishAndClose: 'Ses kaydını bitir ve kapat',
  btnSaveAs: 'Başka adla kaydet',
  btnTryAgain: 'Yeniden dene',
  btnOk: 'Tamam',

  closeUnsavedMsg: '“{name}” değişiklikleri kaydedilsin mi?',
  closeUnsavedDetail: 'Kaydetmezseniz düzeltmeleriniz kaybolur. Yazıya dökülen metin kalır.',

  recordingMsg: 'Ses kaydı alıyorsunuz.',
  recordingTabDetail:
    'Kaydı sürdürürseniz yalnızca sekme kapanır. “Ses kaydediliyor” düğmesi onu geri getirir.',
  recordingHideDetail:
    'Kaydı sürdürürseniz yalnızca pencere gizlenir. Saatin yanındaki simge onu geri getirir.',
  recordingMinimizeDetail: 'Kaydı sürdürürseniz pencere simge durumuna küçültülür.',

  noAnswerMsg:
    'Kayıt programı yanıt vermiyor, bu yüzden kayıt henüz bitmedi. Şimdiye kadarki ses bu bilgisayarda. Biraz sonra yeniden deneyin.',
  endedUnsettledMsg: 'Kayıt bitti. Ses, bu bilgisayardaki kaydedilmemiş ses kayıtları listesinde.',

  settleMsg: 'Ses kaydı dosyaya kaydedilsin mi?',
  settleDetail:
    'Daha sonra’yı seçerseniz kayıt, bu bilgisayardaki kaydedilmemiş ses kayıtları listesinde kalır.',
  discardMsg: 'Bu kayıt silinsin mi?',
  discardDetail: 'Ses silinir. Bu işlem geri alınamaz.',
  discardAddedDetail:
    'Yalnızca az önce kaydettikleriniz silinir. Asıl not kalır. Bu işlem geri alınamaz.',

  deleteMsg: 'Bu kayıt silinsin mi?',
  deleteWithAddedDetail: 'Devamı olarak kaydedilen her şey de silinir. Bu işlem geri alınamaz.',
  deleteChangesMsg: 'Düzeltmeler de kaybolacak.',
  deleteChangesDetail:
    'Bu kaydın eklendiği not okunamıyor, bu yüzden kaydedilmemiş düzeltmeler ona geri taşınamadı. Yine de silinsin mi?',
  deleteRefusedMsg: 'Bir sekmede açık veya hâlâ denetleniyor, bu yüzden silinmedi.',

  changedMsg: 'Bu not başka bir yerde değiştirildi.',
  changedDetail:
    'İki sürümü de korumak için burada gördükleriniz başka bir adla kaydedilir. Dosya olduğu gibi kalır.',
  goneMsg: 'Bu notun dosyası yok olmuş.',
  goneDetail: 'Taşınmış veya silinmiş olabilir. Burada gördüklerinizi başka bir adla kaydedin.',
  notReplacedMsg:
    'Burada bir dosya güvenle değiştirilemez. Özgün dosya olduğu gibi bırakıldı. Başka bir adla veya başka bir yere kaydedin.',
  inUseMsg: 'Bu dosyayı başka bir program kullanıyor, bu yüzden kaydedilmedi.',
  inUseDetail:
    'Dosyayı o programda kapatın veya biraz bekleyip yeniden deneyin. Özgün dosya olduğu gibi bırakıldı.',
  openElsewhere: 'O dosya başka bir sekmede açık. Başka bir ad seçin.',

  updateHeldMsg: 'Kaydı bitirdiğinizde GenOffice güncellemeyi yükler.',

  failNotANote: 'Bu dosya bir sesli not değil.',
  failTooLarge: 'Bu sesli not açılamayacak kadar büyük.',
  failUnreadable: 'Dosya okunamıyor.',
  failGone: 'Bu kayıt artık yok.',
  failNoRecorder:
    'GenOffice’in sesli notlar için gereken bir parçası eksik. GenOffice’i yeniden yükleyin.',
  failSave: 'Not kaydedilemedi. Ses kaydınız hâlâ bu bilgisayarda.',
  failNoSpace: 'Disk dolu. Ses kaydınız hâlâ bu bilgisayarda.',
  failDeleteSound: 'Ses silinemedi.',

  trayRecording: 'Ses kaydediliyor',
  trayPaused: 'Ses kaydı duraklatıldı',
  trayOpen: 'Ses kaydını göster',
} satisfies Record<keyof typeof zh, string>
