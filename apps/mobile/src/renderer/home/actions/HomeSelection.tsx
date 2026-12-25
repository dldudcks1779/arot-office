import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { IconClose, IconMore } from '../../components/MobileIcons'
import { EditBar, IconButton, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { usePdfToolsLink } from '../pdfToolsLink'
import { PDF_TOOLS_ID, useHomePrefs } from '../prefsStore'
import { actionIcon, actionLabelKey } from './actionLabels'
import { selectionBarActions } from './items'
import type { HomeBulkAction, HomeFileItem, HomeListKind } from './types'
import './homeActions.css'

export interface HomeSelectionHeaderProps {
  readonly count: number
  /** [close]; Back does the same through useHomeSelection's layer. */
  readonly onClose: () => void
}

/** Top of selection mode: "n selected" and [close] (spec 3.7). Takes the app bar's place. */
export function HomeSelectionHeader({ count, onClose }: HomeSelectionHeaderProps) {
  const { t } = useMobileLocale()
  return (
    <div className="home-act-selection-header" data-testid="home-act-selection-header">
      <IconButton
        label={t('homeActCloseSelection')}
        icon={<IconClose size={iconPx('m')} />}
        data-testid="home-act-selection-close"
        onClick={onClose}
      />
      <span className="home-act-selection-count" role="status" aria-live="polite">
        {t('homeActSelectedCount', { count })}
      </span>
    </div>
  )
}

export interface HomeSelectionBarProps {
  readonly listKind: HomeListKind
  /** Picked rows in pick order. */
  readonly items: readonly HomeFileItem[]
  readonly onAction: (action: HomeBulkAction) => void
}

/**
 * Bottom bar of selection mode (spec 3.7). [merge] / [make PDF] appear only while PDF tools are on
 * and T3 has linked its tools screen.
 */
export function HomeSelectionBar({ listKind, items, onAction }: HomeSelectionBarProps) {
  const { t } = useMobileLocale()
  const { isEditorOn } = useHomePrefs()
  const link = usePdfToolsLink()
  const [moreOpen, setMoreOpen] = useState(false)
  const layout = selectionBarActions(items, {
    listKind,
    pdfToolsReady: link !== null && isEditorOn(PDF_TOOLS_ID),
  })

  return (
    <>
      <div className="home-act-bar">
        <EditBar
          label={t('homeActBarLabel')}
          testId="home-act-bar"
          items={[
            ...layout.bar.map((action) => ({
              id: action,
              label: t(actionLabelKey(action, true)),
              icon: actionIcon(action),
              showLabel: true,
              disabled: items.length === 0,
              testId: `home-act-bar-${action}`,
              onPress: () => onAction(action),
            })),
            ...(layout.more.length > 0
              ? [
                  {
                    id: 'more',
                    kind: 'disclosure' as const,
                    expanded: moreOpen,
                    label: t('homeActMore'),
                    icon: <IconMore size={iconPx('m')} />,
                    showLabel: true,
                    disabled: items.length === 0,
                    testId: 'home-act-bar-more',
                    onPress: () => setMoreOpen(true),
                  },
                ]
              : []),
          ]}
        />
      </div>
      <Sheet
        open={moreOpen}
        title={t('homeActSelectedCount', { count: items.length })}
        closeLabel={t('homeActCancel')}
        onClose={() => setMoreOpen(false)}
        testId="home-act-bar-more-sheet"
      >
        <div className="mobile-menu-stack">
          {layout.more.map((action) => (
            <button
              key={action}
              type="button"
              className={
                action === 'delete'
                  ? 'mobile-menu-row-btn mobile-btn-danger-text'
                  : 'mobile-menu-row-btn'
              }
              data-testid={`home-act-more-${action}`}
              onClick={() => {
                setMoreOpen(false)
                onAction(action)
              }}
            >
              {actionIcon(action)}
              <span>{t(actionLabelKey(action))}</span>
            </button>
          ))}
        </div>
      </Sheet>
    </>
  )
}
