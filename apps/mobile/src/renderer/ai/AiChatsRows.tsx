import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  clearMobileAiChats,
  countMobileAiChats,
  type MobileAiCommandClient,
} from '@genoffice/mobile-bridge/ai-bridge'
import { Button } from '../ds'
import { useMobileLocale } from '../i18n'
import { AiConfirmSheet } from './AiConfirmSheet'
import { mobileAiRunState, subscribeMobileAiRunState } from './runState'

/**
 * The conversations kept with their documents (Rust `ai/chats.rs`): where they are, and [delete]
 * behind a confirm sheet. Shown while there are any, also when the AI is off: turning it off
 * must not leave them where they cannot be deleted. The open document's conversation goes too.
 */
export function AiChatsRows({ client }: { readonly client: MobileAiCommandClient }) {
  const { t } = useMobileLocale()
  const run = useSyncExternalStore(subscribeMobileAiRunState, mobileAiRunState, mobileAiRunState)
  const [any, setAny] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let gone = false
    void countMobileAiChats(client)
      .then((count) => !gone && setAny(count > 0))
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [client])

  const clear = async () => {
    setConfirming(false)
    setFailed(false)
    try {
      await clearMobileAiChats(client)
      setAny(false)
      window.dispatchEvent(new Event(AI_CHATS_CLEARED_EVENT))
    } catch {
      setFailed(true)
    }
  }

  if (!any) return null
  return (
    <div className="ai-set-results" data-testid="ai-chats-card">
      <div className="mobile-set-row">
        <span className="ds-row-text">
          <span className="mobile-set-label">{t('aiChatsTitle')}</span>
          <span className="ds-row-hint">{t('aiChatsHint')}</span>
        </span>
        <Button
          variant="secondary"
          aria-label={t('aiChatsClear')}
          disabled={run.running}
          onClick={() => setConfirming(true)}
          data-testid="ai-chats-clear"
        >
          {t('aiClear')}
        </Button>
      </div>
      {run.running && <p className="ai-set-hint">{t('aiResultsClearBusy')}</p>}
      {failed && (
        <p className="ai-set-reason" role="alert">
          {t('aiResultsClearFailed')}
        </p>
      )}
      <AiConfirmSheet
        open={confirming}
        title={t('aiChatsClearTitle')}
        body={t('aiChatsHint')}
        confirmLabel={t('aiClear')}
        cancelLabel={t('cancel')}
        onConfirm={() => void clear()}
        onCancel={() => setConfirming(false)}
        danger
        testId="ai-chats-clear-sheet"
      />
    </div>
  )
}

/** Every kept conversation was deleted: the one on screen goes too. */
export const AI_CHATS_CLEARED_EVENT = 'ieum:ai-chats-cleared'
