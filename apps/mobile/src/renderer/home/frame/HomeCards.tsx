import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { cardLabel, type HomeCardItem } from '../../settings/sections/homeSettingsModel'

type Translate = ReturnType<typeof useMobileLocale>['t']

/** Cards whose editor's name does not name a document ("Word (.docx)", "PDF editor"). */
const DOCUMENT_NAMES: Readonly<Record<string, MobileStringKey>> = {
  docx: 'homeNewNameWord',
  pdf: 'homeNewNamePdf',
}

/** The one naming of cards and create tiles: "New HWP", "New Word". The extension is its own line. */
export function homeCardTitle(item: HomeCardItem, t: Translate): string {
  const nameKey = DOCUMENT_NAMES[item.id]
  return t('homeNewKind', { name: nameKey ? t(nameKey) : cardLabel(item, t) })
}
