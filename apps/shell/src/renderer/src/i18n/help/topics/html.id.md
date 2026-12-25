# Editor HTML

Editor HTML membuka .html / .htm dengan dua mode: **Pratinjau** (halaman yang sudah dirender) dan **Sumber**.

- **Pratinjau**: render yang sesungguhnya; stylesheet dan gambar relatif dimuat dari lokasi di samping berkas.
- **Inspektur pratinjau**: klik untuk memilih sebuah elemen, klik dua kali untuk menyunting teksnya di tempat, hapus lewat bilah alat, dan Tanya AI untuk bagian yang dipilih.
- **Slide**: halaman berisi slide mendapat daftar slide di sebelah kiri pratinjau, digambar oleh halaman itu sendiri; klik salah satunya untuk menampilkan slide tersebut. Suntingan yang memuat ulang pratinjau kembali ke slide tempat Anda berada, dan tombol yang Anda ketik di teks slide tidak pernah membalik slide.
- **Mode sumber**: menyunting HTML; ctrl+F untuk mencari, dan Ganti Semua menyimpan penanda yang ditulis ulang.
- **Menyimpan**: setia byte demi byte (BOM/CRLF/baris baru di akhir file dipertahankan); penyimpanan tanpa perubahan tidak menulis ulang.
- **Zoom**: ctrl+roda / cubit untuk memperbesar pratinjau; ctrl+Z di dalam pratinjau membatalkan penyuntingan terakhir.
- **Sembunyikan dari AI**: pada mode sumber, klik kanan sebuah seleksi — isi elemen, nilai atribut, string skrip — dan model melihat penampung; halaman yang dirender tak pernah berubah (rincian di bab panel AI).

## Menyunting slide

Daftar slide di sebelah kiri adalah kerangka presentasi itu sendiri: setiap gambar mini digambar oleh halaman, dan slide yang sedang ditampilkan disorot di daftar.

- **Berpindah antar-slide**: klik sebuah gambar mini, lalu gunakan tombol panah (atau Page Up/Page Down, Home/End) untuk menampilkan slide sebelumnya, berikutnya, pertama, atau terakhir. Fokus bergerak bersama daftar, dan daftar menggulir agar gambar mini saat ini tetap terlihat.
- **Menambah, menyalin, dan menghapus**: klik kanan sebuah gambar mini (atau tekan Shift+F10 atau tombol menu) untuk Slide baru, Duplikat, Pindah ke atas, Pindah ke bawah, dan Hapus. Tindakan yang sama punya tombol pintas: Ctrl/Cmd+M atau Enter menambah slide setelah slide saat ini, Ctrl/Cmd+D menduplikasinya, Delete atau Backspace menghapusnya, dan Ctrl/Cmd+Shift+panah atas/bawah memindahkannya. Anda juga dapat menyeret gambar mini ke posisi baru; sebuah garis menandai tempat jatuhnya, dan Escape membatalkan seretan. Slide terakhir tidak dapat dihapus.
- **Menggeser slide yang diperbesar**: slide digambar pada ukurannya sendiri lalu diskalakan agar muat. Setelah diperbesar, gulir, atau tahan Space (atau tombol tengah mouse) dan seret untuk menggeser tampilan. Menahan Space menampilkan kursor tangan; ketukan Space singkat di halaman biasa tetap menggulir ke bawah.
- **Menyunting teks dan elemen**: klik dua kali teks slide untuk menyuntingnya di tempat; Enter (atau Shift+Enter) menyisipkan pemisah baris (`<br>`). Elemen dapat disalin, dipotong, ditempel, dan diduplikasi dengan Ctrl/Cmd+C/X/V/D; bila tidak ada yang dipilih, isi yang ditempel masuk ke dalam slide yang ditampilkan. Panel gaya terbuka sebagai kolom di samping slide sehingga tidak pernah menutupinya.
- **Mencari dan membatalkan**: Ctrl/Cmd+F mencari di sumber dan berpindah ke slide yang memuat hasilnya; menutup pencarian mengembalikan tampilan seperti semula. Batalkan dan ulangi juga berpindah ke slide yang diubahnya.
- **Catatan pembicara**: strip di bawah slide memuat catatan slide yang ditampilkan. Catatan disimpan di tempat catatan milik halaman sendiri (`data-notes` atau elemen `aside.notes`, seperti yang sudah dipakai presentasi), dan disimpan saat Anda mengklik di tempat lain atau menekan Ctrl/Cmd+Enter. Strip dapat dilipat dan tingginya diubah dari tepi atasnya.
- **Mempresentasikan**: F5 memulai presentasi layar penuh dari slide yang ditampilkan, Ctrl+F5 atau Shift+F5 mempresentasikannya di dalam tab, dan Escape atau F5 mengakhirinya. Tombolnya langsung bekerja tanpa mengklik slide terlebih dahulu.

## Bilah alat

Klik elemen apa pun di pratinjau dan sebuah bilah alat melayang di atasnya:

![Bilah alat melayang di atas elemen yang dipilih](img/html-toolbar.png)

- **File & riwayat**: Simpan, Simpan Sebagai…, Urungkan, Ulangi, Temukan; sakelar **Simpan Otomatis** menulis perubahan secara berkala.
- Sakelar **Pratinjau / Sumber**; **Presentasi** menampilkan halaman di layar penuh.
- **Format**: tebal, miring, tambah/kurangi ukuran font; serta **panel gaya** untuk elemen yang dipilih (warna dan lainnya).
- **Sisipkan**: judul, paragraf, tabel, gambar (dengan tautan), Lainnya.
- **Tindakan gambar** (dengan gambar dipilih): pangkas, **hapus latar belakang**, ganti, kunci rasio aspek.
- **Tindakan elemen** (dengan elemen dipilih di inspektur pratinjau): hapus, duplikat, naikkan/turunkan.
- **Tombol AI**: membuka panel AI; tanyakan apa pun tentang elemen yang dipilih.

## Ekspor

Menu File, semuanya lokal dan semuanya menanyakan tempat untuk menaruh hasilnya:

- **Ekspor sebagai Word…** dan **Ekspor sebagai PDF…** menulis .docx atau .pdf yang sungguhan.
- **Ekspor sebagai ODT…** menulis file .odt (teks OpenDocument) lewat konversi yang sama dengan ekspor Word; jika ada yang berubah atau hilang di tengah jalan, Anda melihat daftarnya dan mengonfirmasi lebih dulu.
- **Ekspor sebagai HTML satu file…** menulis satu .html dengan gambar tertanam di dalamnya. File ini tidak akan menimpa file yang sedang Anda buka, dan memberi tahu berapa gambar yang tidak bisa ditanam.

## Sisipkan kerangka

Untuk halaman kosong, **Sisipkan ▸ Sisipkan kerangka** menulis dokumen minimal dalam mode standar:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title></title>
  </head>
  <body></body>
</html>
```

Setiap bagian ada karena alasan tertentu, dan itulah sebabnya ia berupa perintah, bukan sesuatu yang perlu Anda ketik sendiri:

- **doctype**-nya, atau pratinjau berjalan dalam quirks mode, tempat ukuran kotak dan tata letak tabel mengikuti aturan yang berbeda dari yang Anda harapkan;
- **`lang`**-nya, atau pembaca layar tidak punya bahasa untuk membaca halaman itu, dan peramban memilihkan font serta pemeriksa ejaan untuk bahasa yang salah;
- **charset**-nya, atau halaman berisi teks non-Latin bisa tampil sebagai karakter kacau (mojibake).

Tag meta viewport sengaja tidak disertakan: ini dirender di panel desktop, tanpa ada viewport seluler yang bisa dipengaruhinya.

`lang` mengikuti bahasa antarmuka aplikasi, jadi kerangka yang Anda sisipkan adalah kerangka yang sudah disiapkan untuk perkakas Anda. Suntinglah sesuka hati setelahnya.

Butir ini hanya muncul dalam mode sunting, dan hanya selama dokumennya masih kosong — begitu ada isi, tidak ada lagi yang bisa disisipkan kerangka _ke dalam_.

## Edit persamaan

Ketik secara visual atau edit LaTeX. HTML menyimpan sumber untuk diedit kembali.

Pilih Sisipkan persamaan di bilah alat, gunakan kolom visual, templat atau LaTeX, lalu terapkan. Klik persamaan tersimpan di pratinjau untuk mengeditnya. Untuk menyisipkan dalam teks, pilih paragraf dan matikan baris terpisah; persamaan ditambahkan di akhir paragraf.

Ekspresi yang tidak didukung penata huruf tidak hilang: persamaan tetap menyimpan sumber LaTeX dan menampilkan teks mentah di halaman, sehingga bisa dibuka lagi dan diperbaiki.
