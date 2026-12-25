# Skill

Skill adalah sekumpulan petunjuk kerja untuk AI. Tuliskan sekali saja hal yang Anda kerjakan berulang kali — langkah merapikan catatan rapat, gaya bahasa sebuah laporan, hal-hal yang harus diperiksa setiap kali — lalu panggil skill itu di panel AI, atau biarkan AI memakainya sendiri saat cocok. Skill berupa folder berisi file `SKILL.md` dalam format terbuka, sehingga skill yang dibuat di GenOffice juga bisa langsung dipakai di Claude Code atau Codex.

## Mengaktifkan dan menonaktifkan skill

**Pengaturan ▸ Skill** menampilkan skill yang ada di PC ini, dikelompokkan menurut asalnya. Setiap skill ditampilkan dengan namanya, seperti di agen pemrograman. Pakai kotak pencarian di bagian atas untuk mencari menurut nama atau deskripsi. Skill Anda yang memiliki judul menampilkan judul itu di daftar ini, di daftar `/`, dan pada chip, dengan nama berukuran kecil di sampingnya. Anda juga bisa mencari berdasarkan judul. Nama yang dibuat aplikasi (`skill-…`) tidak ditampilkan di samping judul.

| Sumber                  | Isinya                                                       | Awalnya  |
| ----------------------- | ------------------------------------------------------------ | -------- |
| **Bawaan**              | Skill yang disertakan bersama GenOffice                      | Aktif    |
| **Skill saya**          | Skill yang Anda tambahkan atau buat (`~/.ieumoffice/skills`) | Aktif    |
| **Folder skill Claude** | Skill di `~/.claude/skills`                                  | Nonaktif |
| **Plugin Claude**       | Skill dari plugin Claude yang terpasang                      | Nonaktif |
| **Folder skill Codex**  | Skill di `~/.agents/skills`                                  | Nonaktif |

- Sakelar mengaktifkan atau menonaktifkan skill. Pengaturan yang sama berlaku untuk panel AI di semua editor, Tanya AI di Beranda, dan jendela agen.
- Untuk skill yang aktif, pilih **AI yang menentukan** atau **Hanya saat dipanggil**. Awalnya disetel ke AI yang menentukan. Dengan Hanya saat dipanggil, skill hanya dipakai jika Anda sendiri yang memanggilnya. Pada skill yang nonaktif, pilihan ini tetap tampak redup, jadi Anda bisa mengaturnya sebelum mengaktifkan skill itu lagi.
- Skill dari sumber yang berbeda bisa bernama sama. Label sumber di setiap baris membedakannya. Jika dua skill bernama sama sama-sama aktif, hanya satu yang muncul di daftar `/` dan dipakai: yang lebih dulu menurut urutan Skill saya, Bawaan, Folder skill Claude, Folder skill Codex, Plugin Claude. Baris skill yang lain menyebutkan skill mana yang dipakai sebagai gantinya.
- Menu lainnya berisi **Lihat isi**, **Edit** (hanya skill saya), **Ekspor (zip)** (hanya skill saya), dan **Buka folder**. Skill bawaan tidak memiliki **Buka folder**. **Tempat dipakai** langsung membuka tempat memilih editor yang memakai skill itu.
- Skill saya berada di folder `~/.ieumoffice/skills`. Di Windows, itu adalah `C:\Users\<nama pengguna>\.ieumoffice\skills`. **Buka folder** di menu lainnya membuka folder skill tersebut.
- **Pindahkan ke tempat sampah** memindahkan salah satu skill saya ke tempat sampah sistem, dan dari sana skill itu bisa dipulihkan. Jika ada skill bernama sama dari sumber lain yang nonaktif, konfirmasi menampilkan kotak tercentang untuk mengaktifkannya lagi. Hapus centangnya agar skill itu tetap nonaktif.
- Skill bawaan tidak dihapus, melainkan disembunyikan: pilih **Sembunyikan**. **Tampilkan lagi** di bagian bawah daftar mengembalikannya seperti semula.
- Untuk mengubah skill bawaan atau skill dari program lain, pilih **Salin ke skill saya**. Salinannya muncul di skill saya dan skill aslinya dinonaktifkan.
- Saat skill yang memiliki templat diekspor, dokumen templatnya ikut masuk ke file zip. Pastikan dokumen itu tidak berisi informasi pribadi sebelum Anda mengekspornya.
- **Ekspor beberapa** di bagian atas halaman memasukkan skill yang Anda centang ke satu file zip, satu folder per skill. Penerima zip itu menambahkannya dengan cara yang sama seperti zip skill lain, dan bisa memilih skill mana di dalamnya yang akan dipasang.

## Menambahkan skill

1. Di **Pengaturan ▸ Skill**, klik **Tambah**.
2. Pilih **Dari folder**, **Dari file zip**, **Dari teks yang ditempel**, atau **Dari tautan GitHub**. Untuk teks yang ditempel, tempel seluruh `SKILL.md` mulai dari baris `---` pertamanya, lalu klik **Pratinjau**. Untuk GitHub, masukkan alamat repositori publik, `owner/repo`, atau halaman skill di skills.sh, lalu klik **Cari**.
3. Periksa skill yang ditemukan di pratinjau. Pratinjau menampilkan jumlah dan ukuran file, ada tidaknya skrip, alamat web di dalam teks, file lisensi, dan baris yang perlu dibaca sebelum memasang. **Lihat isi** di bawah sebuah skill membuka teks `SKILL.md` dan file teksnya agar bisa dibaca sebelum memasang.
4. Centang hanya skill yang ingin dipasang, lalu klik **Pasang**. Skill yang dipasang langsung aktif.

Di bawah pratinjau selalu tertulis: "Pasang skill hanya dari sumber yang Anda percayai. Skill memberi AI instruksi, dan di jendela agen skill dapat menjalankan skrip." Baca dulu skill dari sumber yang tidak dikenal sebelum memasangnya.

- Jika skill saya sudah memiliki skill dengan nama yang sama, pilih **Ganti** atau **Lewati** pada baris tersebut. **Ganti** tetap mempertahankan pengaturan skill: aktif/nonaktif, AI yang menentukan / Hanya saat dipanggil, dan tempat dipakai.
- Anda juga bisa melepas file zip skill atau file `SKILL.md` ke jendela GenOffice mana pun. **Pengaturan ▸ Skill** terbuka dengan pratinjau yang sama. Zip dianggap skill jika `SKILL.md` ada di tingkat teratasnya atau setiap folder teratas berisi satu `SKILL.md`; untuk zip lain yang dilepas sendirian, **Pengaturan ▸ Skill** menampilkan "Tidak ada skill yang ditemukan". File `SKILL.md` masuk sendirian: masukkan skill yang punya file lain ke dalam zip.
- **Baris yang perlu dibaca sebelum memasang** adalah baris yang meminta AI mengabaikan instruksi sebelumnya, menyembunyikan sesuatu dari Anda, atau mengambil instruksi dari alamat luar, serta jalur `../` yang menunjuk ke luar folder skill. Masing-masing menampilkan file dan barisnya. Baris ini tidak menghentikan pemasangan, dan skill tanpa baris seperti ini belum tentu aman.
- Saat mengunduh dari GitHub, GenOffice hanya terhubung ke `github.com`, `api.github.com`, dan `codeload.github.com`, dan tidak mengirim data login apa pun. Jika arsipnya terlalu besar atau tidak lolos pemeriksaan keamanan, tidak ada yang dipasang.
- Halaman skill di skills.sh (`https://skills.sh/owner/repo/skill`) dibaca sebagai skill tersebut di repositori GitHub `owner/repo`. GenOffice tidak terhubung ke skills.sh.
- **Skill baru** membuka editor kosong tempat Anda menulis sendiri nama, deskripsi, dan petunjuknya. Kolom **Judul** di paling atas menerima judul dalam bahasa apa pun; nama diisi dari judul dan bisa Anda ubah. Jika skill aktif dari sumber lain memiliki nama yang sama, Anda ditanya sebelum menyimpan, dan menyimpan akan mematikan skill itu. Jika judul tidak memiliki huruf Latin atau angka, nama diisi dengan `skill-` diikuti beberapa karakter. Nama dipakai oleh program lain dan panggilan `/`, jadi boleh dibiarkan apa adanya.

## Memeriksa pembaruan

- Untuk skill yang dipasang dari GitHub, **Periksa pembaruan** di menu lainnya mencari isi yang baru. GitHub hanya dihubungi saat Anda mengekliknya.
- Jika tidak ada perubahan, tertulis "Sudah terbaru". Jika ada, tinjau file yang berubah dan pratinjaunya, lalu klik **Perbarui**.
- Jika Anda sendiri sudah mengedit skill itu setelah memasangnya, akan muncul juga "Suntingan Anda sendiri akan hilang".
- Pembaruan tetap mempertahankan status aktif/nonaktif skill, pilihan AI yang menentukan / Hanya saat dipanggil, dan tempat dipakai.

## Kembali ke versi sebelumnya

Saat Anda mengedit skill milik Anda, memasang skill lain bernama sama di tempatnya, atau memperbaruinya, versi sebelumnya disimpan. Versi itu tidak masuk ke tempat sampah.

- **Versi sebelumnya** di bagian bawah **Lihat isi** atau **Edit** menampilkan versi yang disimpan, dari yang terbaru, beserta kapan dan mengapa masing-masing disimpan dan ukurannya.
- **Lihat perbedaan** menunjukkan baris `SKILL.md` mana yang akan kembali, mana yang akan hilang, dan berkas lain mana yang akan berubah.
- **Kembali ke versi ini** mengembalikan berkas versi itu persis seperti semula. Versi yang sekarang juga disimpan, jadi Anda bisa kembali lagi. Apakah skill menyala dan kapan digunakan tetap seperti yang Anda atur.
- Versi yang disimpan tetap ada sampai Anda menghapusnya. **Hapus** menghapus satu versi untuk selamanya.
- Versi-versi itu berada di folder `~/.ieumoffice/skill-history`. **Pindahkan ke tempat sampah** pada sebuah skill juga memindahkan versi tersimpannya ke tempat sampah.

## Memanggil skill di panel AI

1. Ketik `/` atau `$` di awal kotak input AI atau tepat setelah spasi. Daftar skill yang aktif akan muncul.
2. Lanjutkan mengetik untuk mempersempit daftar. Misalnya, `/meet` menemukan `meeting-minutes`. Kata dalam deskripsi juga bisa dipakai, jadi `/notu` juga menemukannya.
3. Pilih salah satu dengan tombol panah, lalu tekan Enter atau Tab. Skill itu menjadi chip di atas kotak input.
4. Tulis apa yang Anda inginkan, lalu kirim. GenOffice menambahkan isi skill ke permintaan Anda.

- Di panel AI Excel, `$` hanya membuka daftar di awal kotak input, supaya tidak mengganggu alamat sel seperti `$A$1`.
- Anda bisa menambahkan beberapa chip dan menghapus salah satunya dengan ×. Esc hanya menutup daftar; Esc tidak menghentikan AI yang sedang berjalan.
- **Kelola skill…** di bagian bawah daftar membuka **Pengaturan ▸ Skill**.
- Chip tetap melekat pada pesan yang Anda kirim dan pada percakapan yang tersimpan. Saat Anda membuka lagi percakapan itu dan mengirim pesan baru, isi skill yang terkini dibaca ulang. Skill yang sementara itu dihapus atau dinonaktifkan ditandai "Tidak ada" pada chipnya.
- Jika teks skill yang ikut dikirim terlalu panjang, muncul "Skill terlalu besar untuk ikut dikirim" dan tidak ada yang dikirim.

## Skill yang dipakai AI dengan sendirinya

- Untuk skill yang aktif dan disetel ke AI yang menentukan, nama dan deskripsinya diberikan kepada AI dalam bentuk daftar. Jika salah satunya cocok dengan permintaan, AI mengambil isinya dan memakainya.
- Saat AI memakai sebuah skill, percakapan menampilkan "Memakai skill 〈nama〉".
- AI memutuskan dari deskripsi apakah sebuah skill perlu dipakai. Deskripsi yang menyebutkan kapan skill itu dimaksudkan untuk dipakai membantu AI memilih dengan tepat.

## Membuat skill dengan meminta

1. Di panel AI, ucapkan sesuatu seperti "Simpan yang barusan kita kerjakan sebagai skill" atau "Buat skill yang menulis laporan dengan gaya kantor kita".
2. AI memilih langkah dan aturan yang layak diulang, lalu menampilkan kartu **Skill baru**. Nilai yang hanya dipakai sekali ini, seperti nama dan tanggal, tidak dimasukkan ke petunjuk.
3. Periksa dan edit nama, deskripsi, dan petunjuk di kartu. Nama adalah yang ditampilkan di daftar skill dan yang Anda ketik setelah `/`: huruf kecil bahasa Inggris, angka, dan tanda hubung. Kolom **Judul** di atas nama diisi dengan judul yang ditampilkan di daftar, dalam bahasa apa pun.
4. Klik **Simpan**. Skill baru ditambahkan ke skill saya dalam keadaan aktif, dan langsung muncul di daftar `/`.

- Tidak ada file yang ditulis sebelum Anda mengeklik **Simpan**. Jika Anda mengeklik **Batal**, percakapan hanya menyimpannya sebagai "Usulan skill yang tidak disimpan".
- Anda juga bisa meminta agar skill yang sudah ada diubah, misalnya "Ubah skill notulen rapat sesuai cara kita bekerja". Kartunya lalu berjudul **Ubah skill**. Skill saya ditimpa dengan **Ganti**; skill bawaan atau skill dari program lain disimpan sebagai salinan di skill saya dan skill aslinya dinonaktifkan.

## Memilih tempat skill dipakai

Skill yang hanya cocok untuk satu jenis dokumen, misalnya menata slide atau merapikan spreadsheet, bisa ditampilkan hanya di panel AI editor itu. Di editor lain, daftar `/` dan daftar skill yang dipakai AI sendiri jadi lebih pendek, sehingga AI lebih sering memilih skill yang tepat.

- Untuk skill saya, buka **Edit** lalu pilih **Semua editor** atau **Hanya editor ini** di **Tempat dipakai**. Editor yang dipilih ditulis di berkas skill, jadi ikut terbawa saat skill diekspor atau dipindah ke program lain. **Hanya editor ini** dimulai tanpa editor yang dicentang; **Pilih semua** dan **Hapus semua pilihan** mengubah semuanya sekaligus.
- Untuk skill bawaan dan skill dari program lain, ubah di **Tempat dipakai** pada **Lihat isi**. Pilihan ini hanya disimpan di pengaturan PC ini; berkas skill tidak berubah.
- Skill yang tidak dipakai di semua editor menyebutkannya di barisnya, misalnya "Dipakai di: Presentasi".
- Saat AI membuat skill yang hanya cocok untuk satu format, AI juga mengusulkan tempat dipakainya; jika tidak, skill tetap untuk semua editor. Anda bisa mengubahnya di **Tempat dipakai** pada kartu sebelum menyimpan.
- Tanya AI di Beranda dan jendela agen memakai semua skill yang aktif, di mana pun skill itu diatur untuk dipakai.

## Menambahkan dokumen sebagai templat

Saat Anda membuat skill di panel AI sebuah editor, dokumen yang sedang terbuka bisa ikut disertakan sebagai templat. Centang **Simpan juga dokumen ini sebagai templat** di kartu, dan tombolnya menjadi dua.

- **Buat templat kosong**: salinan dokumen terbuka di tab baru, "Pratinjau templat - 〈judul〉", dan AI di tab itu mengosongkan nilai yang sudah diisi, seperti nama, tanggal, dan data pribadi. Periksa tab itu, ubah lagi secara manual bila perlu, lalu klik **Simpan tab ini sebagai templat**; isi tab pada saat itulah yang menjadi templat.
- **Simpan dokumen apa adanya**: menyimpan dokumen saat ini sebagai templat tanpa diubah. Jika dokumen memiliki bagian yang Anda sembunyikan dari AI, tombol ini diblokir agar konten tersembunyi tidak masuk ke templat begitu saja.
- Templat disimpan sebagai salinan dokumen di dalam folder skill. Dokumen aslinya tidak berubah.

## Memakai skill yang memiliki templat

- Skill yang memiliki templat ditandai **Ada templat** di daftar.
- Panggil skill itu sebagai chip lalu kirim, dan salinan templatnya terbuka sebagai dokumen baru tanpa judul; AI di tab itu melanjutkan permintaan Anda. Panel semula menampilkan "Bekerja dengan templat di tab baru" dan **Buka tab**.
- Saat AI sendiri yang memilih skill bertemplat, tab tidak langsung terbuka. Sebagai gantinya, percakapan menampilkan tombol **Buka dokumen baru dari templat ini**.
- Bila dipanggil di dokumen yang sudah berisi, ia bertanya di mana harus bekerja alih-alih langsung membuka tab. **Kerjakan di dokumen ini** mengubah dokumen saat ini sesuai keterampilan tanpa tab baru (file templat tidak dibuka). **Dokumen baru dari templat (lampirkan dokumen ini)** membuka salinan templat di tab baru dan mengirim dokumen saat ini ke panel AI tab itu sebagai lampiran. Agar bisa dilampirkan, dokumen saat ini harus sudah disimpan. Jika belum pernah disimpan atau ada perubahan yang belum disimpan, panel memberi tahu, dan **Buka tanpa melampirkan** membuka salinan tanpa dokumen itu. Tombol yang muncul saat AI sendiri memakai keterampilan bertemplat juga melampirkan dokumen yang berisi. Editor Markdown dan PDF tidak menerima lampiran, jadi templat yang terbuka di sana tidak mendapat lampiran.
- Biasanya Anda menentukan lokasi dokumen baru itu saat pertama kali menyimpannya. Editor Markdown dan HTML menyimpan ke folder bawaan seperti biasa. File templatnya sendiri tetap seperti semula.

## Skill yang memiliki skrip

- Di panel AI biasa dan di Tanya AI pada Beranda, skrip sebuah skill tidak pernah dijalankan. Hanya teks skill yang sampai ke AI.
- Skill yang memiliki skrip ditandai **Ada skrip · berfungsi penuh di jendela agen**, dan saat ditambahkan sebagai chip muncul "Skrip skill ini tidak dijalankan di panel AI biasa". Pengiriman tidak diblokir.
- `hangeul-gosu` tidak memiliki tanda ini, dan pemberitahuan tidak muncul di panel AI editor Hangul. Di sana aplikasi membuat dokumen sendiri dengan Python bawaannya.
- Untuk ikut memakai skripnya, panggil skill itu di jendela agen. Lihat [Mode agen](help://agent-mode).

## Skill bawaan

| Skill                         | Fungsinya                                                                                                                                                                                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `meeting-minutes`             | Mengubah catatan rapat menjadi notulen yang menampilkan keputusan dan tugas tindak lanjut                                                                                                                                                                                                                                      |
| `internal-comms`              | Menulis pengumuman, buletin, laporan kemajuan, FAQ, dan pesan internal lainnya                                                                                                                                                                                                                                                 |
| `humanizer`                   | Mencari ungkapan yang terdengar ditulis AI dan membuatnya wajar                                                                                                                                                                                                                                                                |
| `copy-editing`                | Memeriksa ulang teks bahasa Inggris yang Anda tulis agar lebih jelas dan ringkas                                                                                                                                                                                                                                               |
| `find-skills`                 | Mencari skill yang Anda perlukan di jendela agen dan mengusulkan pemasangannya                                                                                                                                                                                                                                                 |
| `administration-report`       | Menyesuaikan laporan dengan pedoman Kementerian Dalam Negeri dan Keamanan Korea: kalimat naratif, penomoran baku, font yang tersedia di mana saja, tabel sederhana                                                                                                                                                             |
| `administration-report-draft` | Menulis laporan administrasi dari nol dengan format kementerian: bagian, penomoran Ⅰ·1·가, kalimat naratif, judul tabel, dan font yang tersedia                                                                                                                                                                                |
| `docx`                        | Hanya berfungsi di jendela agen. Menjalankan skrip untuk membuat, mengedit, dan membaca file .docx di folder proyek. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti LibreOffice atau pandoc terpasang di PC ini                                                 |
| `pptx`                        | Hanya berfungsi di jendela agen. Menjalankan skrip untuk membuat, mengedit, dan membaca file .pptx di folder proyek. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti LibreOffice atau Poppler terpasang di PC ini                                                |
| `xlsx`                        | Hanya berfungsi di jendela agen. Menjalankan skrip untuk membuat dan mengedit file .xlsx di folder proyek serta menghitung ulang rumusnya. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti LibreOffice terpasang di PC ini                                       |
| `pdf`                         | Hanya berfungsi di jendela agen. Menjalankan skrip untuk membaca, menggabungkan, dan memisahkan file .pdf di folder proyek serta mengisi formulir. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti Poppler atau qpdf terpasang di PC ini                         |
| `hangeul-gosu`                | Membuat dokumen Hangul (.hwpx) dengan tata letak yang rapi: laporan, rencana, surat resmi, pengumuman, buletin, dan lembar kerja. Juga mengisi formulir yang Anda terima serta memeriksa kalimat, angka, dan hasil cetak. Semua yang dibutuhkan sudah ada di aplikasi, jadi tidak perlu memasang apa pun lagi                  |
| `hwp-document`                | Menulis dokumen .hwp atau .hwpx baru dari awal: memilih susunan untuk laporan, rencana, pengumuman, surat resmi, atau notulen, menulis dengan gaya dokumen, lalu memeriksa hasilnya                                                                                                                                            |
| `hwp-worksheet`               | Membuat lembar penilaian formatif, lembar kerja, atau kuis dalam dokumen Hangul: soal yang terkait dengan tujuan pembelajaran, pilihan salah yang memperlihatkan miskonsepsi, tata letak A4 dengan baris nama dan garis jawaban, serta halaman kunci jawaban yang menjelaskan setiap pilihan yang salah                        |
| `school-documents`            | Menulis dokumen administrasi sekolah dalam dokumen Hangul (draf dan surat resmi, rencana, surat untuk orang tua, laporan hasil, notulen): menanyakan fakta yang diperlukan, membiarkan yang belum diketahui sebagai ○○, menulis tanggal, jam, jumlah uang, dan lampiran sesuai aturan resmi, serta memeriksa hitungan anggaran |
| `mindmap`                     | Menyusun peta pikiran dari topik atau bahan: tiga sampai tujuh cabang utama yang seimbang, judul singkat dengan rincian di catatan, dan pemeriksaan struktur di akhir                                                                                                                                                          |
| `diagram`                     | Menggambar diagram yang jelas: memilih jenis yang sesuai, menjaga satu arah alur, label singkat dan sedikit warna, lalu memeriksa tumpang-tindih dan bentuk yang lepas                                                                                                                                                         |
| `html-document`               | Membuat dokumen HTML yang enak dibaca di layar dan rapi saat dicetak: menetapkan pembaca, panjang, dan kertas lebih dulu, lalu memeriksa halaman dan isinya                                                                                                                                                                    |

`copy-editing` dibuat untuk teks pemasaran berbahasa Inggris. `find-skills` hanya berfungsi di jendela agen. Di **Lihat isi** milik skill bawaan, deskripsi ditampilkan dalam bahasa antarmuka, sedangkan petunjuk adalah teks yang diberikan kepada AI dan ditampilkan apa adanya (bahasa Inggris). `docx`, `pptx`, `xlsx`, dan `pdf` hanya berfungsi di jendela agen; semuanya menjalankan skrip dengan Python dan paket yang disertakan dalam aplikasi, dan beberapa langkah memerlukan program seperti LibreOffice, pandoc, atau Poppler terpasang di PC ini. `hwp-document`, `mindmap`, `diagram`, dan `html-document` masing-masing hanya dipakai di editor yang dituju. `hangeul-gosu` membuat dokumen Hangul di panel AI editor Hangul dan di jendela agen. Semua yang dibutuhkan sudah ada di aplikasi, jadi tidak perlu memasang apa pun lagi. Skill Hangul lama `hwp-document`, `hwp-worksheet`, `school-documents`, dan `hwp-official-prose` digabungkan ke dalamnya dan tidak lagi muncul di daftar; skill itu hanya muncul lagi saat aplikasi tidak dapat memakai Python yang disertakannya. Di editor Hangul, `administration-report` dan `administration-report-draft` juga memberi tempat untuknya. Lembar ujian tetap dibuat dengan `hwp-exam-paper`. Jika Anda mematikan atau menyembunyikan `hangeul-gosu`, skill Hangul lama dan dua skill administrasi juga muncul kembali di editor Hangul.

## Di jendela agen

- Jendela agen mengikuti pengaturan aktif/nonaktif yang sama di **Pengaturan ▸ Skill**, dan skill dipanggil di kotak inputnya dengan `/` atau `$` dengan cara yang sama.
- Skill di `.claude/skills` dan `.agents/skills` pada folder proyek dipakai dalam sesi itu tanpa perlu diaktifkan.
- Daftar skill ditetapkan saat sesi dimulai. Jika Anda mengaktifkan atau menonaktifkan skill selama sesi berjalan, muncul "Skill yang diubah berlaku mulai sesi berikutnya".
- Saat agen membuat skill, kartu yang sama muncul di jendela. Untuk templat, pilih di antara dokumen yang terbuka di tab dan file di folder proyek.
- Saat agen menemukan skill yang layak dipasang, muncul usulan pemasangan. Buka dengan **Buka pratinjau** dan klik sendiri **Pasang**; tanpa itu tidak ada yang dipasang. Skill yang dipasang tersedia mulai sesi berikutnya.
