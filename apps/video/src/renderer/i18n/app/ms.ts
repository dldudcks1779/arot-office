import type { zh } from './zh'

export const ms = {
  appName: 'Video',
  untitled: 'Video Baharu',
  loading: 'Membuka editor video…',
  failEditor: 'Editor video tidak dapat dimulakan.',
  btnRetry: 'Cuba lagi',
  menuOpenProject: 'Buka Projek Video…',
  menuUpdate: 'Kemas Kini Editor Video…',
  menuExport: 'Eksport ke MP4…',
  exportFailed: 'Eksport gagal: {error}',
  exporting: 'Mengeksport… {percent}%',
  exportDone: 'Disimpan sebagai {name}.',
  exportShow: 'Tunjukkan dalam folder',
  btnCancel: 'Batal',
  btnClose: 'Tutup',
  speechAskTitle: 'Buat sari kata daripada pertuturan?',
  speechAsk:
    'Model pertuturan ({size} MB) perlu dimuat turun sekali sahaja. Bunyi hanya diproses pada komputer ini dan tidak dihantar ke mana-mana.',
  speechGet: 'Muat turun',
  speechGetting: 'Memuat turun model pertuturan… {percent}%',
  speechHearing: 'Menyalin pertuturan… {percent}%',
  speechNoModel: 'Model pertuturan perlu dimuat turun untuk membuat sari kata daripada pertuturan.',
  speechGetFailed:
    'Model pertuturan tidak dapat dimuat turun. Semak sambungan internet dan cuba lagi.',
  speechFailed: 'Pertuturan tidak dapat disalin. Cuba lagi.',
  speechStopped: 'Penyalinan pertuturan dihentikan.',
  speechRemove: 'Padam Model Pertuturan…',
  speechRemoveAsk:
    'Padam model pertuturan ({size} MB)? Sari kata yang sudah dibuat kekal. Model akan dimuat turun semula apabila anda membuat sari kata daripada pertuturan lagi.',
  speechRemoveYes: 'Padam',
  speechNone: 'Tiada model pertuturan yang dimuat turun.',
  musicDip: 'Perlahankan muzik semasa bercakap',
  musicNone: 'Video ini tiada muzik yang dilaraskan oleh aplikasi.',
  musicNoSpeech:
    'Tiada klip yang mengandungi pertuturan, jadi tiada tempat untuk memperlahankan muzik.',
  musicDipFailed: 'Muzik tidak dapat diperlahankan semasa bercakap. {reason}',
  musicStepChanged:
    'Video telah berubah sejak itu, jadi langkah ini tidak dapat dibuat asal atau dibuat semula.',
} satisfies Record<keyof typeof zh, string>
