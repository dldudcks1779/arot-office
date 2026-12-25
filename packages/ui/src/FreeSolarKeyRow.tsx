import React, { useEffect, useRef, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import type { FreeSolarBridge } from '@genoffice/ai-provider/browser'
import { aiSubscriptionText } from './strings-ai-subscription'
import './ai-subscription.css'

/** how long the green check stays before the row hands over (design 5: "briefly") */
export const FREE_SOLAR_KEY_DONE_MS = 900

/**
 * The person's own Upstage key, pasted and connected: the same row in Settings
 * and in the AI pane once today's Solar Free requests are used up. The key is
 * checked by the main process (listing models, no model call) and saved as the
 * Upstage key provider's, which becomes the AI in use; it bills the person's
 * Upstage account, so the row says so. A refused key keeps what was typed.
 */
export function FreeSolarKeyRow({
  lang,
  bridge,
  disabled = false,
  onConnected,
}: {
  readonly lang: Lang
  readonly bridge: FreeSolarBridge
  readonly disabled?: boolean | undefined
  /** the key was taken and saved; called after the check mark had its moment */
  readonly onConnected?: (() => void) | undefined
}): React.JSX.Element {
  const [key, setKey] = useState('')
  const [phase, setPhase] = useState<'idle' | 'checking' | 'ok' | 'invalid' | 'network'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const t = (k: Parameters<typeof aiSubscriptionText>[1]) => aiSubscriptionText(lang, k)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const connect = async () => {
    const value = key.trim()
    if (!value || phase === 'checking') return
    setPhase('checking')
    const result = await bridge
      .connectKey(value)
      .catch(() => ({ ok: false as const, reason: 'network' as const }))
    if (!result.ok) {
      setPhase(result.reason)
      return
    }
    setPhase('ok')
    timer.current = setTimeout(() => onConnected?.(), FREE_SOLAR_KEY_DONE_MS)
  }

  const error = phase === 'invalid' || phase === 'network'
  const id = 'ai-sub-key-input'
  return (
    <div className="ai-sub-key" data-state={phase}>
      <div className="ai-sub-key-head">
        <label className="ai-sub-key-label" htmlFor={id}>
          {t('freeSolarKeyTitle')}
        </label>
        <button
          type="button"
          className="ai-sub-link"
          data-action="make-key"
          onClick={() => void bridge.openKeyPage()}
        >
          {t('freeSolarKeyMake')} ↗
        </button>
      </div>
      <div className="ai-sub-key-row">
        <input
          id={id}
          className="ai-sub-key-input"
          type="password"
          value={key}
          placeholder="up_..."
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error}
          disabled={disabled || phase === 'checking' || phase === 'ok'}
          onChange={(e) => {
            setKey(e.target.value)
            if (error) setPhase('idle')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void connect()
          }}
        />
        {phase === 'ok' ? (
          <svg
            className="ai-sub-key-check"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="9" fill="currentColor" />
            <path
              d="M6 10.5 8.6 13 14 7.5"
              fill="none"
              stroke="var(--surface)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <button
            type="button"
            className="ai-sub-btn primary"
            data-action="connect-key"
            disabled={disabled || phase === 'checking' || !key.trim()}
            onClick={() => void connect()}
          >
            {t('freeSolarKeyConnect')}
          </button>
        )}
      </div>
      {phase === 'ok' && (
        <p className="ai-sub-key-ok" role="status">
          {t('freeSolarStatusOn')}
        </p>
      )}
      {error && (
        <p className="ai-sub-detail" role="alert">
          {t(phase === 'invalid' ? 'freeSolarKeyInvalid' : 'freeSolarKeyNetwork')}
        </p>
      )}
      {phase !== 'ok' && <p className="ai-sub-note">{t('freeSolarKeyCost')}</p>}
    </div>
  )
}
