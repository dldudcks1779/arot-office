import type { Lang } from '@genoffice/i18n'
import type { FontChoice } from '../../ds/FontChoices'
import './fonts.css'

export const BUNDLED_DOCUMENT_FONT_NAMES = ['맑은 고딕', '바탕', '나눔고딕'] as const

export function documentFontChoices(
  current: string | null,
  existing: readonly string[] = [],
): readonly FontChoice<string>[] {
  const names = new Set([
    ...(current ? [current] : []),
    ...BUNDLED_DOCUMENT_FONT_NAMES,
    ...existing,
  ])
  return Array.from(names, (name) => {
    const escaped = name
      .replaceAll('\\', '\\\\')
      .replaceAll('"', '\\"')
      .replace(/[\r\n\f]/g, (character) => '\\' + character.charCodeAt(0).toString(16) + ' ')
    return { value: name, label: name, previewFamily: '"' + escaped + '", sans-serif' }
  })
}

const labels = {
  ar: ['الخط', 'الافتراضي', 'مختلط', 'خط العرض'],
  cs: ['Písmo', 'Výchozí', 'Smíšené', 'Písmo zobrazení'],
  de: ['Schriftart', 'Standard', 'Gemischt', 'Anzeigeschriftart'],
  en: ['Font', 'Default', 'Mixed', 'Display font'],
  es: ['Fuente', 'Predeterminada', 'Mixta', 'Fuente de visualización'],
  fr: ['Police', 'Par défaut', 'Mixte', 'Police d’affichage'],
  he: ['גופן', 'ברירת מחדל', 'מעורב', 'גופן תצוגה'],
  hi: ['फ़ॉन्ट', 'डिफ़ॉल्ट', 'मिश्रित', 'प्रदर्शन फ़ॉन्ट'],
  id: ['Font', 'Bawaan', 'Campuran', 'Font tampilan'],
  it: ['Carattere', 'Predefinito', 'Misto', 'Carattere di visualizzazione'],
  ja: ['フォント', '既定', '混在', '表示フォント'],
  ko: ['글꼴', '기본값', '혼합', '표시 글꼴'],
  ms: ['Fon', 'Lalai', 'Campuran', 'Fon paparan'],
  nl: ['Lettertype', 'Standaard', 'Gemengd', 'Weergavelettertype'],
  pl: ['Czcionka', 'Domyślna', 'Mieszana', 'Czcionka wyświetlania'],
  pt: ['Fonte', 'Padrão', 'Mista', 'Fonte de exibição'],
  ru: ['Шрифт', 'По умолчанию', 'Смешанный', 'Шрифт отображения'],
  th: ['แบบอักษร', 'ค่าเริ่มต้น', 'ผสม', 'แบบอักษรที่แสดง'],
  tr: ['Yazı tipi', 'Varsayılan', 'Karışık', 'Görüntüleme yazı tipi'],
  vi: ['Phông chữ', 'Mặc định', 'Hỗn hợp', 'Phông chữ hiển thị'],
  zh: ['字体', '默认', '混合', '显示字体'],
  'zh-TW': ['字型', '預設', '混合', '顯示字型'],
} satisfies Record<Lang, [font: string, defaultFont: string, mixed: string, displayFont: string]>

export function fontChoiceStrings(lang: Lang) {
  const [font, defaultFont, mixed, displayFont] = labels[lang]
  return { font, defaultFont, mixed, displayFont }
}
