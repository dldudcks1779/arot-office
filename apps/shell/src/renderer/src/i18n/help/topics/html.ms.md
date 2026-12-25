# Editor HTML

Editor HTML membuka fail .html dan .htm dengan dua mod: **pratonton** untuk halaman yang dipaparkan, dan **sumber** untuk teks asalnya.

- **Pratonton**: memaparkan halaman seperti mana ia akan kelihatan, dan stylesheet serta imej relatif dimuatkan dari lokasi berhampiran fail.
- **Pemeriksa pratonton**: klik untuk memilih elemen, klik dua kali untuk menyunting teksnya di tempat, butang pada bar alat untuk memadam, dan Tanya AI untuk bertanya tentang pilihan semasa.
- **Slaid**: halaman slaid mendapat senarai slaid di sebelah kiri pratonton, dilukis oleh halaman itu sendiri; klik satu untuk memaparkan slaid itu. Suntingan yang memuat semula pratonton kembali ke slaid tempat anda berada, dan kekunci yang anda taip dalam teks slaid tidak pernah menukar slaid.
- **Mod sumber**: menyunting HTML secara langsung, dengan ctrl+F untuk mencari dan Ganti Semua untuk menyimpan penanda yang ditulis semula.
- **Simpanan** mengekalkan setiap bait dengan tepat, termasuk BOM, CRLF, dan baris akhir. Simpanan tanpa perubahan tidak menulis semula fail.
- **Zum**: ctrl dan roda tetikus, atau mencubit dengan dua jari, akan menukar skala pratonton, dan ctrl+Z di dalam pratonton membatalkan suntingan terakhir.
- **Sembunyi daripada AI**: dalam mod sumber, klik kanan pada pemilihan — kandungan elemen, nilai atribut, rentetan skrip — dan model nampak pemegang tempat; halaman terterjemah tidak pernah berubah (butiran dalam bab panel AI).

## Menyunting slaid

Senarai slaid di sebelah kiri ialah garis kasar persembahan itu sendiri: setiap lakaran kecil dilukis oleh halaman, dan slaid yang dipaparkan ditonjolkan dalam senarai.

- **Bergerak antara slaid**: klik lakaran kecil, kemudian gunakan kekunci anak panah (atau Page Up/Page Down, Home/End) untuk memaparkan slaid sebelumnya, seterusnya, pertama atau terakhir. Fokus bergerak bersama senarai, dan senarai menatal supaya lakaran kecil semasa kekal kelihatan.
- **Menambah, menyalin dan memadam**: klik kanan lakaran kecil (atau tekan Shift+F10 atau kekunci menu) untuk Slaid baharu, Pendua, Alih ke atas, Alih ke bawah dan Padam. Tindakan yang sama juga mempunyai kekunci: Ctrl/Cmd+M atau Enter menambah slaid selepas slaid semasa, Ctrl/Cmd+D menduplikasikannya, Delete atau Backspace memadamnya, dan Ctrl/Cmd+Shift+anak panah atas/bawah mengalihkannya. Anda juga boleh menyeret lakaran kecil ke tempat baharu; satu garisan menandakan tempat ia akan jatuh, dan Escape membatalkan seretan. Slaid terakhir tidak boleh dipadam.
- **Menganjur slaid yang dizum**: slaid dilukis pada saiznya sendiri dan diskalakan supaya muat. Selepas dizum, tatal, atau tahan Space (atau butang tengah tetikus) dan seret untuk menggerakkan paparan. Menahan Space menunjukkan kursor tangan; tekanan ringan Space pada halaman biasa masih menatal ke bawah.
- **Menyunting teks dan elemen**: klik dua kali teks slaid untuk menyuntingnya di tempat; Enter (atau Shift+Enter) menyisipkan pemisah baris (`<br>`). Elemen boleh disalin, dipotong, ditampal dan diduplikasi dengan Ctrl/Cmd+C/X/V/D; apabila tiada apa dipilih, kandungan yang ditampal masuk ke dalam slaid yang dipaparkan. Panel gaya dibuka sebagai lajur di sebelah slaid, jadi ia tidak pernah menutupinya.
- **Mencari dan membatalkan**: Ctrl/Cmd+F mencari dalam sumber dan beralih ke slaid yang mengandungi padanan; menutup carian mengembalikan paparan seperti sebelumnya. Batalkan dan buat semula juga beralih ke slaid yang diubahnya.
- **Nota penyampai**: jalur di bawah slaid memegang nota slaid yang dipaparkan. Nota disimpan di tempat nota halaman itu sendiri (`data-notes` atau elemen `aside.notes`, seperti yang sudah digunakan oleh persembahan), dan disimpan apabila anda mengklik di tempat lain atau menekan Ctrl/Cmd+Enter. Jalur boleh dilipat dan ketinggiannya diubah dari tepi atasnya.
- **Mempersembahkan**: F5 memulakan persembahan skrin penuh dari slaid yang dipaparkan, Ctrl+F5 atau Shift+F5 mempersembahkannya dalam tab, dan Escape atau F5 menamatkannya. Kekunci berfungsi serta-merta tanpa mengklik slaid terlebih dahulu.

## Bar alat

Klik pada mana-mana elemen dalam pratonton, dan satu bar alat akan muncul di atasnya:

![Bar alat terapung di atas elemen yang dipilih](img/html-toolbar.png)

- **Fail dan sejarah**: Simpan, Simpan Sebagai, Buat Asal, Buat Semula, Cari, dan Togol **Autosimpan** yang menulis perubahan ke cakera secara berkala.
- Penukar **Pratonton / Sumber** menukar antara paparan halaman dan kodnya, manakala butang **Presentasikan** memaparkan halaman dalam skrin penuh.
- **Pemformatan** merangkumi teks tebal, condong, serta butang untuk membesarkan dan mengecilkan saiz fon. **Panel gaya** tersedia untuk elemen yang dipilih, yang menyediakan warna dan banyak lagi.
- **Sisip** membolehkan anda menambah tajuk, perenggan, jadual, imej melalui pautan, dan unsur-unsur lain.
- **Tindakan imej** apabila imej dipilih: memotong, **mengalih keluar latar belakang**, menggantikan imej, dan mengunci nisbah bidang.
- **Tindakan elemen** apabila elemen dipilih dalam pemeriksa pratonton: memadam, menyalin, dan memindahkan ke atas atau ke bawah.
- **Butang AI** membuka panel AI, dan anda boleh bertanya tentang elemen yang dipilih secara terus.

## Eksport

Menu Fail, semuanya setempat dan semuanya akan bertanya di mana hasilnya perlu disimpan:

- **Eksport sebagai Word…** dan **Eksport sebagai PDF…** menulis .docx atau .pdf yang sebenar.
- **Eksport sebagai ODT…** menulis fail .odt (teks OpenDocument) melalui penukaran yang sama dengan eksport Word; jika ada yang berubah atau hilang dalam proses itu, anda melihat senarainya dan mengesahkan dahulu.
- **Eksport sebagai HTML fail tunggal…** menulis satu .html dengan imej dibbenamkan di dalamnya. Ia tidak akan menimpa fail yang sedang anda buka, dan memberitahu anda berapa imej yang tidak dapat dibbenamkan.

## Sisip kerangka

Bagi halaman kosong, **Sisip ▸ Sisip kerangka** menulis dokumen minimum dalam mod piawaian:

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

Setiap bahagian itu ada sebabnya, dan sebab itulah ia sebuah arahan dan bukan sesuatu yang perlu taip:

- **doctype**, atau pratonton akan berjalan dalam mod quirks, yang menyebabkan saiz kotak dan susun atur jadual mengikut peraturan yang berbeza daripada yang anda jangka;
- **`lang`**, atau pembaca skrin tiada bahasa untuk membaca halaman itu, dan pelayar akan memilih fon serta pemeriksa ejaan untuk bahasa yang salah;
- **charset**, atau halaman yang mengandungi teks bukan Latin boleh dinyahkod sebagai mojibake.

Meta viewport sengaja tidak disertakan: ini dipaparkan dalam panel desktop tanpa sebarang viewport mudah alih yang perlu dipengaruhinya.

`lang` mengikut bahasa antara muka aplikasi, jadi kerangka yang anda sisip ialah kerangka yang alat anda sudah pun disediakan untuknya. Anda boleh menyuntingnya dengan bebas selepas itu.

Baris item itu hanya muncul dalam mod suntingan, dan hanya semasa dokumen itu kosong — tiada apa-apa untuk disisipkan kerangka _ke dalam_ sebaik sahaja ada kandungan.

## Sunting persamaan

Taip secara visual atau sunting LaTeX. HTML menyimpan sumber untuk disunting semula.

Pilih Sisip persamaan pada bar alat, gunakan medan visual, templat atau LaTeX, kemudian gunakan. Klik persamaan tersimpan dalam pratonton untuk menyuntingnya. Untuk sisipan dalam teks, pilih perenggan dan matikan baris berasingan; persamaan ditambah di hujung perenggan.

Ungkapan yang tidak dapat dizahirkan oleh penetap huruf tidak hilang: persamaan mengekalkan sumber LaTeX dan memaparkan teks mentah pada halaman, jadi ia boleh dibuka semula dan dibetulkan.
