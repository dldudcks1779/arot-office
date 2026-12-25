import { useI18n } from '../i18n/locale'
import {
  builtinTemplateById,
  useTemplateSelection,
  type TemplateSelectionState,
} from './template-selection-state'

interface TemplatePickerProps {
  state: TemplateSelectionState
  galleryOpen: boolean
  appliesNotice: boolean
  onBrowse: () => void
  onRemove: () => void
}

export function TemplatePicker({
  state,
  galleryOpen,
  appliesNotice,
  onBrowse,
  onRemove,
}: TemplatePickerProps) {
  const { t } = useI18n()
  const selection = useTemplateSelection(state)
  const name = selection
    ? selection.kind === 'builtin'
      ? (builtinTemplateById(selection.key)?.name ?? selection.key)
      : selection.key
    : null

  return (
    <div className="ai-tpl-picker">
      {appliesNotice && selection && (
        <div className="ai-tpl-notice" role="status">
          {t('aiTplAppliesToNew')}
        </div>
      )}
      <div className="ai-tpl-bar">
        <span className={selection ? 'ai-tpl-chip ai-tpl-chip-selected' : 'ai-tpl-chip'}>
          <button
            type="button"
            className="ai-tpl-chip-main"
            aria-haspopup="dialog"
            aria-expanded={galleryOpen}
            {...(name
              ? {
                  'aria-label': t('aiTplChipChange') + ': ' + name,
                  'data-tip': t('aiTplChipChange'),
                }
              : {})}
            onClick={(event) => {
              event.currentTarget.focus()
              onBrowse()
            }}
          >
            {name ?? t('aiTplChipPick')}
          </button>
          {selection && (
            <button
              type="button"
              className="ai-tpl-chip-remove"
              aria-label={t('aiTplChipRemove')}
              data-tip={t('aiTplChipRemove')}
              onClick={() => {
                onRemove()
                void state.remove()
              }}
            >
              <svg width="12" height="12" viewBox="0 0 32 32" aria-hidden>
                <path
                  d="M24 9.4L22.6 8L16 14.6L9.4 8L8 9.4l6.6 6.6L8 22.6l1.4 1.4 6.6-6.6 6.6 6.6 1.4-1.4-6.6-6.6z"
                  fill="currentColor"
                />
              </svg>
            </button>
          )}
        </span>
        {selection && selection.adjustments.length > 0 && (
          <>
            <span className="ai-tpl-adjust-mark">{t('aiTplAdjustMark')}</span>
            <button
              type="button"
              className="ai-tpl-adjust-clear"
              onClick={() => void state.clearRequests()}
            >
              {t('aiTplAdjustClear')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
