import type { zh } from './zh'

export const id = {
  recording: 'Sedang merekam',
  paused: 'Dijeda',
  showRecording: 'Ke rekaman',
  unsavedTitle: 'Rekaman yang belum disimpan',
  recordedOn: 'Direkam {when}',
  addedTo: 'Direkam sebagai sambungan {name}',
  unread: 'Ada suara yang tak terbaca',
  endedDisk: 'Perekaman berakhir: ruang habis',
  endedAppAbsent: 'Perekaman berakhir: aplikasi tertutup',
  endedSystem: 'Perekaman berakhir: komputer dimatikan atau keluar akun',
  endedBroken: 'Perekaman terputus',
  checking: 'Memeriksa',
  open: 'Buka',
  delete: 'Hapus',
  openOne: 'Buka {name}',
  deleteOne: 'Hapus {name}',
  models: 'Model transkripsi',
  modelsDesc:
    'Model yang mengubah rekaman menjadi teks memakai {size} di komputer ini. Jika dihapus, model akan diunduh lagi saat diperlukan.',
  modelsDelete: 'Hapus model',
  modelsConfirm:
    'Hapus model transkripsi? Transkripsi yang sedang berjalan akan berhenti. Rekaman dan teks tetap ada.',
  modelsFailed: 'Model tidak dapat dihapus.',
} satisfies Record<keyof typeof zh, string>
