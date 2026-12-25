import type { zh } from './zh'

export const tr = {
  pageGrid: 'Sayfa ızgarası',
  pageGridTip:
    'Tüm sayfaları ızgarada görün. Bir sayfayı açmak için çift tıklayın veya Enter tuşuna basın, kapatmak için Esc tuşuna basın.',
  pageGridCount: '{total} sayfa',
  pageGridSelected: '{count} seçili',
  pageGridSizeLabel: 'Küçük resim boyutu',
  pageGridSmaller: 'Küçült',
  pageGridLarger: 'Büyüt',
  pageGridClose: 'Okuma görünümüne dön',
  pageGridPageLabel: 'Sayfa {page}',
} satisfies Record<keyof typeof zh, string>
