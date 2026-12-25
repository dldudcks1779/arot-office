// The AI panel's title row: the model in use, and a new chat. In the title row rather than in
// the panel, so a phone keeps that room for the answer.
import { useState } from 'react'
import { FREE_SOLAR_NAME } from '@genoffice/ai-provider/browser'
import type { MobileCurrentModel } from '../ai/modelChoice'
import { Button, IconButton, iconPx } from '../ds'
import { useMobileLocale } from '../i18n'
import { IconChevronDown, IconPlus } from './MobileIcons'
import { Sheet } from './Sheet'
import './AiPanelHeader.css'

export interface AiPanelHeaderProps {
  readonly model: MobileCurrentModel | null
  /** an answer is on its way: neither can change now */
  readonly busy: boolean
  readonly onOpenModelSheet: () => void
  /** absent while there is nothing to clear */
  readonly onNewChat?: () => void
}

export function AiPanelHeader({ model, busy, onOpenModelSheet, onNewChat }: AiPanelHeaderProps) {
  const { t } = useMobileLocale()
  const [asking, setAsking] = useState(false)
  const isSolar = model?.provider === 'upstage-free'
  return (
    <>
      {model && (
        <button
          type="button"
          className="mobile-ai-model-chip"
          data-testid="ai-model-chip"
          disabled={busy}
          aria-label={t('aiModelChipLabel', {
            model: isSolar ? FREE_SOLAR_NAME : model.model || model.provider,
          })}
          title={busy ? t('aiModelBusyHint') : t('aiModelPickTitle')}
          onClick={onOpenModelSheet}
        >
          <span className="mobile-ai-model-chip-text" dir="auto">
            {isSolar
              ? FREE_SOLAR_NAME
              : model.model ||
                (model.provider === 'custom' ? t('aiModelCustomServer') : model.provider)}
          </span>
          <IconChevronDown size={iconPx('s')} />
        </button>
      )}
      <span className="mobile-ai-header-space" />
      {onNewChat && (
        <IconButton
          label={t('aiNewChat')}
          icon={<IconPlus size={iconPx('m')} />}
          disabled={busy}
          onClick={() => setAsking(true)}
          data-testid="ai-new-chat"
        />
      )}
      <Sheet
        open={asking}
        title={t('aiNewChatTitle')}
        closeLabel={t('cancel')}
        onClose={() => setAsking(false)}
        initialDetent="auto"
        testId="ai-new-chat-sheet"
      >
        <div className="mobile-ai-new-chat">
          <p className="mobile-muted">{t('aiNewChatBody')}</p>
          <Button
            variant="primary"
            wide
            data-testid="ai-new-chat-confirm"
            onClick={() => {
              setAsking(false)
              onNewChat?.()
            }}
          >
            {t('aiNewChatConfirm')}
          </Button>
        </div>
      </Sheet>
    </>
  )
}
