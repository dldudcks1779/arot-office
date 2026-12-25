/**
 * "Free models only" inside OpenRouter's row. On unless the person turns it
 * off: with it on Rust refuses every paid model. Before a key is saved it is
 * the caller's draft; with a key it is saved at once, and the key stays.
 */
import { SwitchRow } from '../ds'
import { useState } from 'react'
import { OPENROUTER_FREE_MODELS, isOpenRouterFreeModel } from '@genoffice/ai-provider/browser'
import type {
  MobileAiSettingsPatch,
  MobileAiSettingsSnapshot,
} from '@genoffice/mobile-bridge/transport'
import { useMobileLocale } from '../i18n'
import type { MobileAiSettingsSlot } from './settingsSlot'
import { messageKeyOf } from './settingsText'

/**
 * The settings patch of a press, and the free model it moves to, if it does.
 * On: a paid (or no) model becomes a free one. Off: the model stays as it is,
 * and a missing one becomes a free one too, since the provider's own default
 * is paid; nothing paid runs until the person picks it.
 */
export function openRouterFreeOnlyPatch(
  settings: MobileAiSettingsSnapshot,
  on: boolean,
): { readonly patch: MobileAiSettingsPatch; readonly movedTo: string | null } {
  const stored = settings.modelByProvider.openrouter?.trim() ?? ''
  if (isOpenRouterFreeModel(stored) || (!on && stored)) {
    return { patch: { openrouterFreeOnly: on }, movedTo: null }
  }
  const listed = settings.configuredProviders.openrouter?.models ?? []
  const free =
    OPENROUTER_FREE_MODELS.find((id) => listed.includes(id)) ??
    listed.find((id) => isOpenRouterFreeModel(id)) ??
    OPENROUTER_FREE_MODELS[0]!
  return {
    patch: { openrouterFreeOnly: on, modelPatch: { provider: 'openrouter', model: free } },
    movedTo: free,
  }
}

export interface OpenRouterFreeSwitchProps {
  readonly settings: MobileAiSettingsSnapshot
  readonly slot?: MobileAiSettingsSlot
  /** before a key is saved: what the key will be saved with */
  readonly draft: { readonly on: boolean; readonly onChange: (on: boolean) => void } | null
}

export function OpenRouterFreeSwitch({ settings, slot, draft }: OpenRouterFreeSwitchProps) {
  const { t } = useMobileLocale()
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState<{ readonly text: string; readonly failed: boolean } | null>(null)

  const save = async (on: boolean) => {
    if (!slot?.client) return
    const { patch, movedTo } = openRouterFreeOnlyPatch(settings, on)
    setSaving(true)
    setNote(null)
    try {
      slot.applyAiSettings?.(await slot.client.setAiSettings(patch))
      if (movedTo) {
        setNote({ text: t('settingsOpenRouterMovedToFree', { model: movedTo }), failed: false })
      }
    } catch (err) {
      const unavailable = messageKeyOf(err) === 'mobile.vault.keystoreUnavailable'
      setNote({
        text: t(unavailable ? 'aiKeyStoreSaveBlocked' : 'aiToolsErrSaveFailed'),
        failed: true,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <SwitchRow
        title={t('settingsOpenRouterFreeOnly')}
        hint={t('settingsOpenRouterFreeOnlyHint')}
        checked={draft ? draft.on : settings.configuredProviders.openrouter?.freeOnly === true}
        disabled={saving || (!draft && !slot?.client)}
        onChange={(on) => (draft ? draft.onChange(on) : void save(on))}
        testId="openrouter-free-only"
      />
      {note && (
        <p
          className={note.failed ? 'ai-set-reason' : 'ai-set-hint'}
          role="status"
          data-testid="openrouter-free-note"
        >
          {note.text}
        </p>
      )}
    </>
  )
}
