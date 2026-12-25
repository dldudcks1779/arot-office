import { useEffect, useRef, useState } from 'react'
import { isOpenRouterFreeModel } from '@genoffice/ai-provider/browser'
import type { AiProviderConfig, AiSettings, FreeAiQuota } from '@genoffice/ai-provider/browser'
import type { TFunc } from './locale'
import { FREE_AI_IDLE, freeAiFailureMessage } from './free-ai-cards'
import type { FreeAiAttempt } from './free-ai-cards'
import { readAiSettings } from './settings-ai'

/** the settings file, re-read whenever any window writes it */
export function useAiSettings(): AiSettings | null {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  useEffect(() => {
    let alive = true
    const load = () => {
      void readAiSettings().then((next) => {
        if (alive && next) setSettings(next)
      })
    }
    load()
    const off = window.aiOffice?.onAiSettingsChanged?.(load)
    return () => {
      alive = false
      off?.()
    }
  }, [])
  return settings
}

export function OpenRouterConnection({
  t,
  config,
  disabled,
}: {
  t: TFunc
  config: AiProviderConfig
  disabled: boolean
}) {
  const [attempt, setAttempt] = useState<FreeAiAttempt>(FREE_AI_IDLE)
  const [quota, setQuota] = useState<FreeAiQuota | null>(null)
  const hasKey = Boolean(config.apiKey.trim())
  const free = hasKey && isOpenRouterFreeModel(config.model)
  const waiting = attempt.phase === 'waiting'
  const waitingRef = useRef(false)

  useEffect(() => {
    setQuota(null)
    if (!free) return
    let alive = true
    void window.aiOffice
      .getFreeAiQuota('openrouter')
      .then((next) => {
        if (alive) setQuota(next)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [free, config.apiKey])

  useEffect(
    () => () => {
      if (waitingRef.current) void window.aiOffice.cancelFreeAiConnect()
    },
    [],
  )

  const connect = async () => {
    waitingRef.current = true
    setAttempt({ phase: 'waiting' })
    const result = await window.aiOffice
      .connectFreeAi({ provider: 'openrouter', activate: false })
      .catch(() => ({ ok: false as const, reason: 'network' as const }))
    waitingRef.current = false
    setAttempt(result.ok ? FREE_AI_IDLE : { phase: 'failed', reason: result.reason })
  }
  if (hasKey) {
    return free && quota ? (
      <p className="set-field-desc" data-note="quota">
        {t('freeQuota', { remaining: quota.remaining, limit: quota.limit })}
      </p>
    ) : null
  }

  if (config.baseUrl?.trim()) return null

  const error = attempt.phase === 'failed' ? freeAiFailureMessage(attempt.reason) : undefined
  const message = waiting ? 'freeWaiting' : error
  return (
    <div>
      <button
        type="button"
        className="set-btn"
        data-action="connect-browser"
        disabled={disabled || waiting}
        onClick={() => void connect()}
      >
        {t('freeConnectBrowser')}
      </button>
      {waiting && (
        <button
          type="button"
          className="ai-sub-link"
          onClick={() => void window.aiOffice.cancelFreeAiConnect()}
        >
          {t('cancel')}
        </button>
      )}
      {message && (
        <p className="set-field-desc" role={error ? 'alert' : 'status'}>
          {t(message)}
        </p>
      )}
    </div>
  )
}
