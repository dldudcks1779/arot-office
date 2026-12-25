# HTML düzenleyici

HTML düzenleyici .html / .htm dosyalarını iki modda açar: **önizleme** (işlenmiş sayfa) ve **kaynak**.

- **Önizleme**: gerçek işleme; göreli stil sayfaları ve görseller dosyanın yanından yüklenir.
- **Önizleme denetçisi**: bir öğeyi seçmek için tıklayın, metnini yerinde düzenlemek için çift tıklayın, araç çubuğundan silin ve seçim üzerinde AI’a sorun.
- **Slaytlar**: slaytlardan oluşan bir sayfada önizlemenin solunda, sayfanın kendisi tarafından çizilen bir slayt listesi belirir; birine tıklayarak o slaytı gösterin. Önizlemeyi yeniden yükleyen bir düzenleme sizi üzerinde olduğunuz slayda geri getirir ve bir slaydın metnine yazdığınız tuşlar slaytı asla değiştirmez.
- **Kaynak modu**: HTML’i düzenleyin; Ctrl+F bulur, Tümünü değiştir yeniden yazılan işaretlemeyi kaydeder.
- **Kaydetme**: bayt düzeyinde birebir (BOM/CRLF/sondaki yeni satır korunur); değişiklik yapılmamış kaydetmeler dosyayı yeniden yazmaz.
- **Yakınlaştırma**: Ctrl+tekerlek / iki parmakla önizlemeyi ölçekleyin; önizleme içinde Ctrl+Z son düzenlemeyi geri alır.
- **AI’dan gizleme**: kaynak modunda bir seçime sağ tıklayın — öğe içerikleri, öznitelik değerleri, betik dizeleri — model bunların yerine bir yer tutucu görür; işlenmiş sayfa hiç değişmez (ayrıntılar AI paneli bölümünde).

## Slaytları düzenleme

Soldaki slayt listesi sunumun kendi içindekiler bölümüdür: her küçük resim sayfanın kendisi tarafından çizilir ve gösterilen slayt listede vurgulanır.

- **Slaytlar arasında geçiş**: bir küçük resme tıklayın, ardından ok tuşlarıyla (ya da Page Up/Page Down, Home/End ile) önceki, sonraki, ilk veya son slaytı gösterin. Odak listeyle birlikte taşınır ve geçerli küçük resim görünür kalsın diye liste kaydırılır.
- **Slayt ekleme, kopyalama ve silme**: bir küçük resme sağ tıklayın (ya da Shift+F10 veya menü tuşuna basın); Yeni slayt, Çoğalt, Yukarı taşı, Aşağı taşı ve Sil seçenekleri çıkar. Aynı işlemlerin tuşları da vardır: Ctrl/Cmd+M veya Enter geçerli slaytın ardına slayt ekler, Ctrl/Cmd+D çoğaltır, Delete veya Backspace siler, Ctrl/Cmd+Shift+yukarı/aşağı ok taşır. Bir küçük resmi yeni bir yere sürükleyebilirsiniz de; bir çizgi nereye düşeceğini gösterir ve Escape sürüklemeyi iptal eder. Son slayt silinemez.
- **Yakınlaştırılmış slaytı kaydırma**: slayt kendi boyutunda çizilir ve pencereye sığacak şekilde ölçeklenir. Yakınlaştırdıktan sonra kaydırın ya da Space (veya farenin orta düğmesi) basılıyken sürükleyerek görünümü taşıyın. Space basılıyken el imleci görünür; sıradan bir sayfada Space'e kısa bir basış yine aşağı kaydırır.
- **Metin ve öğeleri düzenleme**: bir slaytın metnine çift tıklayarak yerinde düzenleyin; Enter (veya Shift+Enter) satır sonu (`<br>`) ekler. Öğeler Ctrl/Cmd+C/X/V/D ile kopyalanır, kesilir, yapıştırılır ve çoğaltılır; hiçbir şey seçili değilken yapıştırılan içerik gösterilen slaydın içine girer. Stil paneli slaydın yanında bir sütun olarak açılır, böylece onu hiç kapatmaz.
- **Bulma ve geri alma**: Ctrl/Cmd+F kaynakta arar ve eşleşmeyi içeren slayda geçer; bulmayı kapatmak görünümü eskisine döndürür. Geri al ve yinele de değiştirdikleri slayda geçer.
- **Konuşmacı notları**: slaydın altındaki şerit gösterilen slaydın notlarını tutar. Notlar sayfanın kendi not yerine (`data-notes` ya da sunumun zaten kullandığı bir `aside.notes` öğesi) kaydedilir ve başka bir yere tıklayınca veya Ctrl/Cmd+Enter'a basınca uygulanır. Şerit katlanabilir ve üst kenarından yüksekliği değiştirilebilir.
- **Sunma**: F5 gösterilen slayttan tam ekran sunumu başlatır, Ctrl+F5 veya Shift+F5 sunumu sekme içinde gösterir, Escape veya F5 bitirir. Tuşlar önce slayda tıklamadan hemen çalışır.

## Araç çubuğu

Önizlemede herhangi bir öğeye tıklayın, üzerinde bir araç çubuğu belirir:

![Seçili bir öğenin üzerindeki yüzen araç çubuğu](img/html-toolbar.png)

- **Dosya ve geçmiş**: Kaydet, Farklı kaydet, Geri al, Yinele, Bul; **Otomatik kaydet** anahtarı değişiklikleri belirli aralıklarla yazar.
- **Önizleme / Kaynak** geçişi; **Sunum** sayfayı tam ekran gösterir.
- **Biçimlendirme**: kalın, italik, yazı tipi boyutunu büyüt/küçült; seçili öğe için **stil paneli** (renkler ve daha fazlası).
- **Ekle**: başlık, paragraf, tablo, görsel (bağlantıyla), daha fazlası.
- **Görsel işlemleri** (bir görsel seçiliyken): kırp, **arka planı kaldır**, değiştir, en-boy oranını kilitle.
- **Öğe işlemleri** (önizleme denetçisinde bir öğe seçiliyken): sil, çoğalt, yukarı/aşağı taşı.
- **AI düğmesi**: AI panelini açar; doğrudan seçili öğe hakkında soru sorun.

## Dışa aktarma

Dosya menüsünde, hepsi yerel çalışır ve hepsi sonucu nereye koyacağınızı sorar:

- **Word olarak dışa aktar…** ve **PDF olarak dışa aktar…** gerçek bir .docx veya .pdf yazar.
- **ODT olarak dışa aktar…** bir .odt (OpenDocument metni) dosyası yazar; Word dışa aktarmasıyla aynı dönüşümü kullanır ve yolda bir şey değişir veya düşerse önce listeyi görüp onaylarsınız.
- **Tek dosyalık HTML olarak dışa aktar…** görsellerin içine gömüldüğü tek bir .html yazar. Açık olan dosyanın üzerine yazmaz ve gömemediği görsellerin sayısını söyler.

## İskelet ekle

Boş bir sayfa için **Ekle ▸ İskelet ekle** asgari bir standartlar kipi belgesi yazar:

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

Her parça bir nedenle oradadır; bu yüzden yazılacak bir şey değil, bir komuttur:

- **doctype** olmadan önizleme quirks modunda çalışır; orada kutu boyutlandırma ve tablo yerleşimi beklediğinizden farklı kurallara uyar;
- **`lang`** olmadan ekran okuyucunun sayfayı okuyacağı bir dil olmaz ve tarayıcı yanlış dil için bir yazı tipi ve yazım denetleyicisi seçer;
- **charset** olmadan Latin alfabesi dışı bir metin sayfası bozuk karakterlerle çözülebilir.

Viewport meta bilerek yoktur: bu, etkileyeceği bir mobil görünüm alanı olmayan bir masaüstü bölmesinde işlenir.

`lang`, uygulamanın arayüz dilini izler; böylece eklediğiniz iskelet, araçlarınızın zaten hazır olduğu dildir. Sonrasında serbestçe düzenleyin.

Bu öğe yalnızca düzenleme modunda ve yalnızca belge boşken görünür — içerik olduktan sonra iskeletin _içine_ ekleneceği bir şey yoktur.

## Denklemi düzenle

Görsel olarak yazın veya LaTeX düzenleyin. Kaydedilen HTML, sonradan düzenleyebilmeniz için kaynağı korur.

Araç çubuğunda Denklem ekle’yi seçin. Görsel alanı, şablonları veya LaTeX’i kullanın, ardından uygulayın. Bir kaydedilmiş denklemi yeniden düzenlemek için önizlemede ona tıklayın. Satır içi matematik için bir paragraf seçin ve ayrı satır seçeneğini kapatın; denklem o paragrafın sonuna eklenir.

Dizgi motorunun işleyemediği bir ifade kaybolmaz: denklem LaTeX kaynağını korur ve ham metni sayfada gösterir; böylece onu yeniden açıp düzeltebilirsiniz.
