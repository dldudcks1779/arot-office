import type { zh } from './zh'

export const tr = {
  inkPen: 'Kalem',
  inkPenHint:
    'Kalemle yazın. ▾ altından dolma kalem veya tükenmez kalem, kalınlık ve renk seçin. Dolma kalem, kalem tabletinin baskısını izler',
  inkPenMenu: 'Kalem türü, kalınlık ve renk',
  inkFountain: 'Dolma kalem',
  inkBallpoint: 'Tükenmez kalem',
  inkKind: 'Tür',
  inkWidth: 'Kalınlık',
  inkColor: 'Renk',
  inkHighlighter: 'Serbest vurgulayıcı',
  inkHighlighterHint:
    'Metne yapışmayan yarı saydam bir çizgiyi elle çizin. Düz bir çizgi için sonda kısa bir süre bekleyin. Renk ve kalınlık için sağ tıklayın',
  inkTextBox: 'Not metin kutusu',
  inkTextBoxHint:
    'Metni not metin kutusu olarak ekler. Diğer PDF uygulamaları bunu not olarak gösterir ve belge metni değişmez',
  inkEraser: 'Silgi',
  inkEraserHint:
    'Silgi — kayıtlı el yazısını, şekilleri ve vurguları da siler. İmzalara ve notlu vurgulara dokunmaz',
  inkTextPlaceholder: 'Metin yazın',
  inkTextDone: 'Bitti',
  inkTextBold: 'Kalın',
  inkTextFont: 'Yazı tipi',
  inkTextSize: 'Yazı boyutu',
  inkTextColor: 'Metin rengi',
  inkSelectSaved: 'Seçmek için tıklayın',
  inkTextUndrawable:
    'Bu yazı tipinde bazı karakterler yok. Başka bir yazı tipi seçin veya o karakterleri kaldırın.',
  inkRedrawOthers: 'Başka uygulamalarda yazılan el yazısı biraz farklı görünecek.',
  inkMemoSkip: 'Notlu bir vurguyu kaldırmak için üzerine tıklayıp silin.',
  inkLocked: 'Bu not kilitli olduğu için değiştirilemez.',
  inkRepliedWhole: 'Yanıtı olan el yazısı her zaman tamamen silinir.',
  inkRewriteSkipped:
    'Sayfa {pages} üzerindeki yazı değişiklikleri kaydedilemedi ve olduğu gibi bırakıldı',
  inkTextBoxSkipped: 'Sayfa {pages} üzerindeki not metin kutuları kaydedilemedi',
  inkMarginSkipped: 'Sayfa {pages} üzerindeki kenar boşluğu değişiklikleri kaydedilemedi',
  inkMoveSkipped: 'Sayfa {pages} üzerindeki not taşımaları kaydedilemedi',
  inkTextEdit: 'Metni düzenle',
  inkTextBoxReplied:
    'Yanıtı olan bir metin kutusunun metni veya biçimi değiştirilemez. Yalnızca taşınabilir veya silinebilir.',
  inkTextBoxTarget:
    'Seçmek için tıklayın · taşımak için sürükleyin · metni düzenlemek için çift tıklayın',
  inkTextBoxResize: 'Kutu genişliğini değiştirmek için sürükleyin',
  inkColorBlack: 'Siyah',
  inkColorBlue: 'Mavi',
  inkColorRed: 'Kırmızı',
  inkColorGreen: 'Yeşil',
  inkColorYellow: 'Sarı',
  inkColorPink: 'Pembe',
  inkColorOrange: 'Turuncu',
  inkEngineLoading: 'El yazısı araçları hâlâ hazırlanıyor. Birazdan yeniden deneyin.',
} satisfies Record<keyof typeof zh, string>
