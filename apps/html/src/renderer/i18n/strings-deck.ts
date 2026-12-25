/**
 * 22-language UI strings for slide deck editing in the host (edit failures and clipboard notices).
 */
import type { Lang } from '@genoffice/i18n'

export type HtmlDeckStringKey = 'editFailed'

type Dict = Record<HtmlDeckStringKey, string>

const EN: Dict = {
  editFailed: 'Could not change this part.',
}

const STRINGS: Record<Lang, Dict> = {
  zh: {
    editFailed: '无法更改这一部分。',
  },
  en: EN,
  ja: {
    editFailed: 'この部分を変更できませんでした。',
  },
  ko: {
    editFailed: '이 부분을 바꾸지 못했습니다.',
  },
  fr: {
    editFailed: 'Impossible de modifier cette partie.',
  },
  de: {
    editFailed: 'Dieser Teil konnte nicht geändert werden.',
  },
  es: {
    editFailed: 'No se pudo cambiar esta parte.',
  },
  th: {
    editFailed: 'ไม่สามารถแก้ไขส่วนนี้ได้',
  },
  id: {
    editFailed: 'Bagian ini tidak dapat diubah.',
  },
  ru: {
    editFailed: 'Не удалось изменить эту часть.',
  },
  ar: {
    editFailed: 'تعذّر تغيير هذا الجزء.',
  },
  pt: {
    editFailed: 'Não foi possível alterar esta parte.',
  },
  it: {
    editFailed: 'Impossibile modificare questa parte.',
  },
  pl: {
    editFailed: 'Nie można zmienić tej części.',
  },
  cs: {
    editFailed: 'Tuto část se nepodařilo změnit.',
  },
  nl: {
    editFailed: 'Dit onderdeel kon niet worden gewijzigd.',
  },
  ms: {
    editFailed: 'Bahagian ini tidak dapat diubah.',
  },
  he: {
    editFailed: 'לא ניתן לשנות חלק זה.',
  },
  hi: {
    editFailed: 'इस भाग को बदला नहीं जा सका।',
  },
  'zh-TW': {
    editFailed: '無法變更這一部分。',
  },
  vi: {
    editFailed: 'Không thể thay đổi phần này.',
  },
  tr: {
    editFailed: 'Bu bölüm değiştirilemedi.',
  },
}

export function htmlDeckText(lang: Lang, key: HtmlDeckStringKey): string {
  return (STRINGS[lang] ?? EN)[key]
}
