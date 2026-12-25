# PDF araçları

Günlük PDF işleri için görev odaklı ayrı bir pencere. Sonuç her zaman yeni bir dosya olarak kaydedilir ve orijinal dosya değişmez. Bu penceredeki tüm araçlar yalnızca bu bilgisayarda çalışır ve yapay zekâ kullanmaz.

## Nasıl çalışır

1. Giriş ekranında **Dosya aç** yanındaki **PDF araçları ›** düğmesine tıklayın veya PDF düzenleyicisinin **Sayfa** sekmesinden **PDF araçları** penceresini açın. Ayrı bir pencere açılır.
2. Bir görev seçin (veya adıyla arayın), gereken dosyaları seçin ya da sürükleyip bırakın, seçenekleri ayarlayın ve **Yeni dosya olarak kaydet** düğmesine tıklayın.
3. Kaydettikten sonra **Sekmede aç** sonucu hemen gösterir, **Klasörde göster** klasörü açar ve **Bu dosyayla devam et** sonucu doğrudan başka bir araca aktarır.

## Araçlar

| Grup               | Araçlar                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Sayfaları düzenle  | PDF birleştir, PDF böl, Sayfaları PDF olarak çıkar, Sayfaları düzenle, Çapraz birleştir, Sırayı ters çevir, Tümünü döndür, Boş sayfaları kaldır |
| Yazdırmaya hazırla | Çift taraflı baskı için sayfa ekle, Sayfaları birleştir, Sayfa boyutu, Sayfaları böl                                                            |
| Süsle              | Arka plan ekle                                                                                                                                  |
| Temizle            | Açıklamaları kaldır                                                                                                                             |
| Dönüştür           | Görselleri PDF’e dönüştür, Belgeleri PDF’ye dönüştür, Görselleri dışa aktar, PDF dönüştürücü, Metin olarak kaydet, Taranmış PDF OCR             |
| Boyut ve güvenlik  | Boyutu küçült, Parola ekle, Parolayı kaldır, Dosyayı onar, Kişisel bilgileri karart                                                             |
| PDF düzenleyicide  | Filigran ve üst/alt bilgi, Sayfaları kırp, Düzenle, imzala, karart                                                                              |

**PDF düzenleyicide** grubundaki kartlar seçilen PDF’i bir düzenleyici sekmesinde açar. Komutu oradaki şeritten seçin.

## Bilinmesi gerekenler

- Bir kaynak dosyanın ya da kaydedilmemiş değişikliklerle açık bir dosyanın üzerine yazamazsınız.
- Dosyaları doğrudan pencereye sürükleyip bırakabilirsiniz. Tek PDF araçları ayrıca birden fazla PDF’i tek çıktı klasöründe işlemek için **Toplu işlem** modunu destekler (PDF böl ve Kişisel bilgileri karart hariç).
- Parola korumalı bir PDF eklerseniz bu görev için şifresiz bir kopyanın kilidini açmak üzere parolayı doğrudan panelde girin. Parolasını bilmediğiniz bir dosya açılamaz.
- **Boyutu küçült** alan dağılımını (görseller, yazı tipleri, akışlar, meta veriler) gösterir; hazır düzeyler, hedef dosya boyutu, gri tonlama, web optimizasyonu ve meta veri silmeyi destekler.
- **Sayfaları düzenle** küçük resimlerle sayfa sırasını değiştirmenize, döndürmenize, çoğaltmanıza, silmenize veya boş sayfa eklemenize ve birden fazla PDF’in sayfalarını birleştirmenize olanak tanır.
- **Belgeleri PDF’ye dönüştür** Word, Excel, PowerPoint, HWP, Markdown, HTML, zihin haritası ve EPUB dosyalarını ayrı ayrı veya birleştirerek PDF’e dönüştürür. Uzak web görsellerine bağlantı veren HTML veya Markdown dosyaları dönüştürülürken, normal PDF dışa aktarımında olduğu gibi bu görsel adresleri indirilebilir.
- **Taranmış PDF OCR** yerleşik çevrimdışı OCR motoruyla taranmış PDF’lere aranabilir görünmez metin katmanı ekler.
- **Dosyayı onar** yalnızca hâlâ okunabilen bölümleri geri getirir. Yeni dosyayı açıp hiçbir sayfanın eksik olmadığını denetleyin.
- **Boş sayfaları kaldır** yalnızca adayları gösterir. Yalnızca işaretlediğiniz sayfalar kaldırılır ve tek bir karakter içeren sayfa bile aday olmaz.
- **Açıklamaları kaldır** form alanlarını korur, bağlantıları ise yalnızca işaretlerseniz kaldırır. Kaldırılan açıklamaların içeriği yeni dosyada kalmaz.
- **PDF Böl** özel aralıklar (tek dosyada birleştirme dahil), sayfa sayısı, yer imleri veya en fazla dosya boyutuna göre böler; adlandırma ve alt klasör seçeneği sunar.

## Kişisel bilgileri bulma ve karartma

**Kişisel bilgileri karart** metin katmanı olan PDF içindeki kişisel bilgileri bulur, her bulguyu gözden geçirmenizi sağlar ve ardından kişisel bilgiler silinmiş bir PDF ile takma adlı bir metin dosyası yazar. Yalnızca bu bilgisayarda çalışır; yapay zekâ da ağ da kullanmaz.

- Aranacak türleri ve eşleşme düzeyini seçin. Sayfa başlığı gibi etiketsiz görünen adları önce **Karartılacak adlar** listesine ekleyin.
- Listedeki Korece adlar soyadı olmadan ve satır sonu ya da boşluklarla bölündüğünde de bulunur. 지원 veya 하늘 gibi aynı zamanda sıradan sözcük olan adlar, karar verebilmeniz için çevresindeki metinle birlikte işaretsiz gösterilir. Tek heceli bir ad tek başına aranmaz.
- Araç tek seferde bir PDF ile çalışır. **Ara** dosyanın her sayfasını gezer; başka bir dosya eklemeden önce **Yeni iş** düğmesine basın.
- Denetim tablosu sayfayı, türü, değeri ve notu gösterir. Adlar ve adresler **Denetlenmeli** olarak işaretlenir. **Değeri göster** tek bir değeri açar, **Bu değerin tümü** ise o değerin geçtiği her yeri seçer veya seçimini kaldırır.
- Hiçbir şey kendiliğinden karartılmaz: yalnızca seçili kalanlar silinir. **Daha fazla işaretle** ile aramanın kaçırdığı bir alanın çevresine dikdörtgen çizebilirsiniz.
- Karartılmış PDF geri alınamaz ve metin dosyası her değeri `{{성명1}}` gibi bir işaretle değiştirir. Eşleme tablosu, **Tabloyu kaydet** düğmesine basmadıkça bellekte kalır ve sonuçların yanına hiçbir zaman yazılmaz.
- Belge bilgileri, yer imleri ve ekler de temizlenir ve sonuç kaydedilmeden önce denetlenir. Yalnızca görsel olan bir sayfa bulunamaz ve araç, sonucu temiz ilan etmek yerine bunu söyler.

## Şu durumlarda deneyin

| Durum                                                                                 | Kullanılacak araçlar                                     |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Birkaç belgeyi tek seferde iki yönlü yazdırmak, her biri ön yüzden başlayacak şekilde | Çift taraflı baskı için sayfa ekle → Sayfaları birleştir |
| Tek yönlü tarayıcıdan gelen tek ve çift sayfaları tek bir PDF’te birleştirmek         | Çapraz birleştir                                         |
| Sayfaları yeniden sıralamak, fazlalıkları silmek veya boş ayırıcı sayfa eklemek       | Sayfaları düzenle                                        |
| Taranmış bir PDF’i metin aranabilir hâle getirmek                                     | Taranmış PDF OCR                                         |
| Office, HWP, Markdown, HTML, zihin haritası veya EPUB dosyalarını PDF’e dönüştürmek   | Belgeleri PDF’ye dönüştür                                |
| PDF sayfalarını PNG veya JPG görselleri (ya da ZIP arşivi) olarak kaydetmek           | Görselleri dışa aktar                                    |
| Bir PDF’i Word, Excel, PowerPoint, HWPX, Markdown veya EPUB biçimine dönüştürmek      | PDF dönüştürücü                                          |
| Bir PDF’i e-posta eki boyut sınırına sığacak şekilde küçültmek                        | Boyutu küçült                                            |
| Her sayfaya şirket veya kurum antetli kâğıdı yerleştirmek                             | Arka plan ekle                                           |
| İncelenmiş bir belgeyi göndermeden önce yorumları temizlemek                          | Açıklamaları kaldır                                      |
| Birkaç fotoğrafı özel döndürme ve kaliteyle tek PDF olarak teslim etmek               | Görselleri PDF’e dönüştür                                |
| İndirmesi yarıda kalan bir PDF açılmıyor                                              | Dosyayı onar                                             |
