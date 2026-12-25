import type { zh } from './zh'

export const id = {
  pdfRedactTitle: 'Redaksi permanen',
  pdfRedactModeGroup: 'Mode redaksi',
  pdfRedactModeText: 'Teks',
  pdfRedactModeRect: 'Kotak',
  pdfRedactModeFind: 'Cari',
  pdfRedactCount: '{count} ditandai',
  pdfRedactCountEmpty: 'Belum ada tanda',
  pdfRedactClearAll: 'Hapus semua',
  pdfRedactApply: 'Terapkan',
  pdfRedactClose: 'Tutup redaksi',
  pdfRedactMarkAction: 'Tandai redaksi',
  pdfRedactDeleteMark: 'Hapus tanda',
  pdfRedactMarkLabel: 'Tanda redaksi {index}',
  pdfRedactResizeCorner: 'Ubah ukuran area',
  pdfRedactTooSmall: 'Gambar area sedikit lebih besar.',
  pdfRedactNoTextOnPage:
    'Halaman ini tidak memiliki teks yang dapat dipilih. Gambar kotak untuk meredaksi.',
  pdfRedactCapReached:
    'Maksimal 500 area per penerapan. Terapkan 500 pertama lalu lanjutkan sisanya.',
  pdfRedactStructureBlocked:
    'Struktur halaman tidak dapat diubah selama masih ada tanda redaksi yang belum diterapkan.',
  pdfRedactFindTitle: 'Cari dan redaksi semua',
  pdfRedactFindPlaceholder: 'Masukkan teks untuk diredaksi',
  pdfRedactFindRun: 'Cari',
  pdfRedactFindMatchCase: 'Cocokkan huruf',
  pdfRedactFindWholeWord: 'Kata utuh',
  pdfRedactFindScanning: 'Mencari dokumen… ({scanned}/{total})',
  pdfRedactFindStop: 'Hentikan',
  pdfRedactFindEmptyQuery: 'Masukkan teks untuk dicari di seluruh dokumen.',
  pdfRedactFindNoHits: 'Tidak ada teks yang cocok.',
  pdfRedactFindNoTextLayer:
    'Dokumen ini tidak memiliki lapisan teks. Gambar kotak secara langsung.',
  pdfRedactFindSwitchRect: 'Redaksi dengan kotak',
  pdfRedactFindPageHeader: 'Halaman {page}',
  pdfRedactFindSelectAll: 'Pilih semua',
  pdfRedactFindMarkSelected: 'Tandai {count} dipilih',
  pdfRedactFindMarkAll: 'Tandai semua ({count})',
  pdfRedactSaveFirstTitle: 'Simpan editan lain dulu?',
  pdfRedactSaveFirstBody:
    'Simpan perubahan lain yang tertunda sebelum menerapkan redaksi permanen.',
  pdfRedactSaveFirstConfirm: 'Simpan dan lanjutkan',
  pdfRedactConfirmTitle: 'Terapkan redaksi permanen',
  pdfRedactConfirmSummary: 'Menghapus permanen {count} area di {pages} halaman.',
  pdfRedactConfirmIrreversible:
    'Setelah diterapkan, teks, gambar, dan anotasi di area bertanda akan dihapus permanen dan tidak dapat dipulihkan.',
  pdfRedactConfirmResidualGeneral:
    'Teks pada properti dokumen (judul, penulis), penanda, dan lampiran tidak dihapus oleh redaksi area.',
  pdfRedactConfirmResidualFound: 'Peringatan: “{term}” masih ada di: {channels}.',
  pdfRedactConfirmAttachments: 'Dokumen ini berisi {count} lampiran yang tidak akan dihapus.',
  pdfRedactConfirmSaveNew: 'File asli tetap utuh. File baru ({name}) akan disimpan dan dibuka.',
  pdfRedactConfirmSaveInPlace:
    'Perubahan diterapkan langsung pada salinan ini dan tidak dapat dibatalkan.',
  pdfRedactConfirmApply: 'Terapkan redaksi',
  pdfRedactChannelTitle: 'judul dokumen',
  pdfRedactChannelAuthor: 'penulis',
  pdfRedactChannelSubject: 'subjek',
  pdfRedactChannelKeywords: 'kata kunci',
  pdfRedactChannelCreator: 'pembuat',
  pdfRedactChannelProducer: 'produser',
  pdfRedactChannelXmp: 'metadata XMP',
  pdfRedactChannelOutline: 'penanda',
  pdfRedactProgressTitle: 'Menerapkan redaksi permanen',
  pdfRedactStageChecking: 'Memeriksa file…',
  pdfRedactStageApplying: 'Menghapus konten secara permanen…',
  pdfRedactStageSaving: 'Menyimpan file…',
  pdfRedactAppliedNew: 'Redaksi permanen diterapkan dan disimpan sebagai file baru.',
  pdfRedactAppliedCopy: 'Redaksi permanen diterapkan pada salinan ini.',
  pdfRedactErrFormField:
    'Tidak dapat meredaksi di atas kolom formulir. Buat salinan lewat [⋯] › Simpan sebagai › “Ratakan ke halaman” terlebih dahulu.',
  pdfRedactErrSharedImage:
    'Redaksi atas gambar yang dipakai bersama di beberapa tempat diblokir demi keamanan.',
  pdfRedactErrFormXObject: 'Konten di dalam grup gambar khusus tidak dapat dihapus dengan aman.',
  pdfRedactErrOom:
    'Memori perangkat tidak cukup. Tutup aplikasi lain atau redaksi lebih sedikit area sekaligus.',
  pdfRedactErrFailed: 'Gagal menerapkan redaksi permanen. File asli dan tanda tetap aman.',
  pdfRedactLeaveTitle: 'Buang tanda dan keluar?',
  pdfRedactLeaveBody:
    'Ada {count} tanda redaksi yang belum diterapkan. Keluar sekarang akan membiarkan konten asli tetap ada.',
  pdfRedactLeaveContinue: 'Lanjut menandai',
  pdfRedactLeaveDiscard: 'Buang dan keluar',
  pdfRedactErrSameTarget: 'Tidak dapat menimpa file asli. Pilih nama file yang berbeda.',
  pdfRedactSaveStructureFirst:
    'Ada perubahan struktur halaman yang belum disimpan. Simpan terlebih dahulu sebelum memulai penyuntingan permanen.',
  pdfRedactMarksClearedAfterStructureSave:
    'Struktur halaman berubah sehingga tanda sebelumnya dihapus. Silakan tandai area lagi.',
  pdfRedactFindSkipped:
    '{count} kecocokan tidak dapat ditutup secara otomatis dan dikecualikan. Silakan tutup dengan kotak.',
  pdfRedactPostCheckResidual:
    'Peringatan: teks yang ditandai (“{terms}”) masih ada di halaman tersebut. Periksa dan tutup dengan kotak.',
} as const satisfies Record<keyof typeof zh, string>
