// Free Solar in the AI panel: its name in the screen's language in the model
// picker, and its own prompt when it is chosen but turned off.
import { describe, expect, it } from 'vitest'
import {
  FREE_PARTNER_ID,
  normalizeAiSettings,
  selectAiProvider,
} from '@genoffice/ai-provider/browser'
import type { AiSettings } from '@genoffice/ai-provider/browser'
import { aiProviderPickerGroups } from '../src/ai-model-picker-options'
import { aiConnectPromptView, aiRunErrorText, freeSolarStopText } from '../src/ai-subscription'
import { aiSubscriptionText } from '../src/strings-ai-subscription'

const on = (): AiSettings => ({
  ...normalizeAiSettings({ providers: {} }),
  provider: FREE_PARTNER_ID,
  freePartnerOn: true,
})

describe('the model picker', () => {
  it('names it Solar Free, a proper name the same in every language', () => {
    const group = aiProviderPickerGroups(on(), {}).find((g) => g.id === FREE_PARTNER_ID)
    expect(group?.label).toBe('Solar Free')
  })

  it('does not list it while it is off', () => {
    const off = { ...on(), freePartnerOn: undefined }
    expect(aiProviderPickerGroups(off, {}).some((g) => g.id === FREE_PARTNER_ID)).toBe(false)
  })
})

describe('the prompt while it is chosen but off', () => {
  it('asks to turn it on in Settings, not to fill in a key', () => {
    const choice = selectAiProvider({ ...on(), freePartnerOn: undefined }, {})
    const view = aiConnectPromptView(choice)
    expect(view).toMatchObject({
      titleKey: 'connectFreeSolarTitle',
      bodyKey: 'connectFreeSolarBody',
      settings: true,
      providers: [],
    })
    expect(aiSubscriptionText('ko', view!.titleKey)).toBe('Solar Free가 꺼져 있습니다')
  })
})

describe('the stop notices', () => {
  it('words a stop by its code and the daily limit with its reset time', () => {
    expect(freeSolarStopText('en', 'token_shared')).toContain('several networks')
    expect(freeSolarStopText('ko', 'daily_limit', '오전 12:00')).toContain('오전 12:00')
    // an unknown code reads as a temporary failure, never as raw text
    expect(freeSolarStopText('en', 'something_new')).toBe(freeSolarStopText('en', 'unavailable'))
    expect(aiRunErrorText('ko', { kind: 'free-ai', freeCode: 'off_topic' })).toContain(
      '문서 작업에만',
    )
    // a request about the document is refused now and then: the notice says how to ask again
    expect(freeSolarStopText('ko', 'off_topic')).toContain('“이 문서에서”')
    expect(freeSolarStopText('en', 'off_topic')).toContain('“in this document”')
  })
})
