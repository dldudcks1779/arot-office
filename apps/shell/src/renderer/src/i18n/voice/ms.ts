import type { zh } from './zh'

export const ms = {
  recording: 'Sedang merakam',
  paused: 'Dijeda',
  showRecording: 'Pergi ke rakaman',
  unsavedTitle: 'Rakaman yang belum disimpan',
  recordedOn: 'Dirakam {when}',
  addedTo: 'Dirakam sebagai sambungan {name}',
  unread: 'Ada bunyi yang tidak terbaca',
  endedDisk: 'Rakaman tamat: ruang habis',
  endedAppAbsent: 'Rakaman tamat: apl telah ditutup',
  endedSystem: 'Rakaman tamat: komputer dimatikan atau log keluar',
  endedBroken: 'Rakaman terputus',
  checking: 'Menyemak',
  open: 'Buka',
  delete: 'Padam',
  openOne: 'Buka {name}',
  deleteOne: 'Padam {name}',
  models: 'Model transkripsi',
  modelsDesc:
    'Model yang menukar rakaman kepada teks menggunakan {size} pada komputer ini. Jika dipadamkan, model dimuat turun semula apabila diperlukan.',
  modelsDelete: 'Padam model',
  modelsConfirm:
    'Padam model transkripsi? Transkripsi yang sedang berjalan akan berhenti. Rakaman dan teks kekal.',
  modelsFailed: 'Model tidak dapat dipadamkan.',
} satisfies Record<keyof typeof zh, string>
