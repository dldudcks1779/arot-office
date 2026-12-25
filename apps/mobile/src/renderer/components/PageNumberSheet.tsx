import { useEffect, useState } from 'react'
import {
  DEFAULT_PAGE_NUMBER,
  PAGE_NUMBER_PLACES,
  PAGE_NUMBER_SHAPES,
  type PageNumberPlace,
  type PageNumberSetting,
  type PageNumberShape,
} from '../editors/pageNumbers'
import { Button, ChoiceGroup, SwitchRow } from '../ds'
import { useMobileLocale, type MobileStringKey } from '../i18n'
import { Sheet } from './Sheet'

const PLACE_LABELS: Record<PageNumberPlace, MobileStringKey> = {
  none: 'pageNumberNone',
  bottomCenter: 'pageNumberBottomCenter',
  bottomRight: 'pageNumberBottomRight',
  topCenter: 'pageNumberTopCenter',
  topRight: 'pageNumberTopRight',
}

/** Shapes are shown by example; the examples read the same in every language. */
const SHAPE_EXAMPLES: Record<PageNumberShape, string> = {
  digit: '1, 2, 3',
  upperRoman: 'I, II, III',
  lowerRoman: 'i, ii, iii',
  hangulSyllable: '가, 나, 다',
}

export interface PageNumberSheetProps {
  readonly open: boolean
  readonly onClose: () => void
  /** The document's setting; null when it uses one the phone does not offer. */
  readonly current: PageNumberSetting | null
  readonly onApply: (setting: PageNumberSetting) => void
}

/** Page numbers for the whole document: place, shape and dashes (design system sheet). */
export function PageNumberSheet({ open, onClose, current, onApply }: PageNumberSheetProps) {
  const { t } = useMobileLocale()
  const [setting, setSetting] = useState<PageNumberSetting>(current ?? DEFAULT_PAGE_NUMBER)

  useEffect(() => {
    if (open) setSetting(current ?? DEFAULT_PAGE_NUMBER)
  }, [open, current])

  const numbered = setting.place !== 'none'

  return (
    <Sheet
      open={open}
      title={t('pageNumber')}
      closeLabel={t('cancel')}
      onClose={onClose}
      testId="hwp-page-number-sheet"
    >
      <div className="mobile-choice-sheet">
        <h3 className="mobile-format-group-title">{t('pageNumberPlace')}</h3>
        <ChoiceGroup
          label={t('pageNumberPlace')}
          value={setting.place}
          onChange={(place) => setSetting((s) => ({ ...s, place }))}
          options={(Object.keys(PAGE_NUMBER_PLACES) as PageNumberPlace[]).map((value) => ({
            value,
            label: t(PLACE_LABELS[value]),
          }))}
        />
        {numbered && (
          <>
            <h3 className="mobile-format-group-title">{t('pageNumberShape')}</h3>
            <ChoiceGroup
              label={t('pageNumberShape')}
              value={setting.shape}
              onChange={(shape) => setSetting((s) => ({ ...s, shape }))}
              options={(Object.keys(PAGE_NUMBER_SHAPES) as PageNumberShape[]).map((value) => ({
                value,
                label: SHAPE_EXAMPLES[value],
              }))}
            />
            <SwitchRow
              title={t('pageNumberDash')}
              checked={setting.dash}
              onChange={(dash) => setSetting((s) => ({ ...s, dash }))}
            />
          </>
        )}
        <Button
          variant="primary"
          wide
          data-testid="hwp-page-number-apply"
          onClick={() => onApply(setting)}
        >
          {t('pageNumberApply')}
        </Button>
      </div>
    </Sheet>
  )
}
