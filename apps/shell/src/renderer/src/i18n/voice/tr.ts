import type { zh } from './zh'

export const tr = {
  recording: 'Ses kaydediliyor',
  paused: 'Duraklatıldı',
  showRecording: 'Ses kaydına git',
  unsavedTitle: 'Kaydedilmemiş ses kayıtları',
  recordedOn: 'Kayıt zamanı: {when}',
  addedTo: '{name} notunun devamı olarak kaydedildi',
  unread: 'Okunamayan ses var',
  endedDisk: 'Kayıt bitti: yer kalmadı',
  endedAppAbsent: 'Kayıt bitti: uygulama kapalıydı',
  endedSystem: 'Kayıt bitti: bilgisayar kapandı veya oturum kapatıldı',
  endedBroken: 'Kayıt kesildi',
  checking: 'Denetleniyor',
  open: 'Aç',
  delete: 'Sil',
  openOne: '{name} öğesini aç',
  deleteOne: '{name} öğesini sil',
  models: 'Yazıya dökme modelleri',
  modelsDesc:
    'Kayıtları metne çeviren modeller bu bilgisayarda {size} yer kaplıyor. Silinirse gerektiğinde yeniden indirilir.',
  modelsDelete: 'Modelleri sil',
  modelsConfirm:
    'Yazıya dökme modelleri silinsin mi? Süren bir yazıya dökme işlemi durur. Kayıtlar ve metin kalır.',
  modelsFailed: 'Modeller silinemedi.',
} satisfies Record<keyof typeof zh, string>
