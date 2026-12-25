// The settings' AI section (track T7 AI-T6, spec 3.5): the AI switch's hint
// and "stop and turn off?", the self-hosted server row, and the AI tool
// switches. Everything runs on a scripted Rust; no network, no real key.
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  AI_MEDIA_PROVIDERS,
  AI_PROVIDERS,
  OPENROUTER_FREE_MODELS,
  getProviderAdapter,
} from '@genoffice/ai-provider/browser'
import type {
  MobileAiSettingsSnapshot,
  MobileAppPrefs,
  MobileAppPrefsPatch,
} from '@genoffice/mobile-bridge/transport'
import {
  publishMobileAiRunState,
  registerMobileAiStopAll,
  stopAllMobileAi,
} from '../src/renderer/ai/runState'
import { mobileModelAllowed, mobileModelGroups } from '../src/renderer/ai/modelChoice'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ko } from '../src/renderer/i18n/ko'
import { ko as aiKo } from '../src/renderer/i18n/ai/ko'
import { SettingsScreen, type SettingsScreenProps } from '../src/renderer/settings/SettingsScreen'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import {
  EMPTY_SNAPSHOT,
  TOOLS_DEFAULT,
  byTestId,
  choose,
  click,
  commandsNamed,
  headerOf,
  makeSettingsFake,
  mountSettings,
  settle,
  typeInto,
  unmountAll,
} from './ai-settings-fake'

// Picture making is left out of 1.0 (tools/release.ts); these tests keep its code working.
vi.mock('../src/renderer/ai/tools/release', () => ({ MOBILE_IMAGE_GENERATION_RELEASED: true }))

const bareRoots: Root[] = []

afterEach(() => {
  for (const root of bareRoots.splice(0)) act(() => root.unmount())
  unmountAll()
  publishMobileAiRunState({ running: false, queued: 0 })
})

const toggle = () => byTestId<HTMLInputElement>('settings-ai-enabled-toggle')!

/** The settings screen alone (no useMobileAi): the run state comes from the module store. */
async function mountBare(
  aiEnabled = true,
  overrides: Partial<
    Pick<SettingsScreenProps, 'aiSettings' | 'chatgptStatus' | 'onValidateAndSaveKey'>
  > = {},
): Promise<{
  prefs: () => MobileAppPrefs
  updates: MobileAppPrefsPatch[]
}> {
  const holder: { prefs: MobileAppPrefs | null } = { prefs: null }
  const updates: MobileAppPrefsPatch[] = []
  function Bare() {
    const [prefs, setPrefs] = useState<MobileAppPrefs>({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled,
    })
    holder.prefs = prefs
    return (
      <SettingsScreen
        prefs={prefs}
        aiSettings={overrides.aiSettings ?? EMPTY_SNAPSHOT}
        chatgptStatus={overrides.chatgptStatus ?? { state: 'hidden' }}
        backups={[]}
        onBack={() => {}}
        onUpdatePrefs={(patch) => {
          updates.push(patch)
          setPrefs((prev) => ({ ...prev, ...patch }))
        }}
        onSelectProvider={() => {}}
        onValidateAndSaveKey={overrides.onValidateAndSaveKey ?? (async () => {})}
        onRemoveKey={async () => {}}
        onChatgptSignIn={async () => {}}
        onChatgptSignOut={async () => {}}
        onRestoreBackup={async () => {}}
        onDeleteBackup={async () => {}}
      />
    )
  }
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  bareRoots.push(root)
  await act(async () => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>
          <Bare />
        </BackStackProvider>
      </MobileLocaleProvider>,
    )
  })
  return { prefs: () => holder.prefs!, updates }
}

describe('the AI switch', () => {
  it('shows the one-line hint under the switch', async () => {
    await mountBare(false)
    const hint = byTestId('ai-enabled-hint')
    expect(hint?.textContent).toBe(aiKo.aiEnabledHint)
    expect(toggle().closest('.mobile-set-row')?.contains(hint)).toBe(true)
  })

  it('asks for consent before turning on; agreeing turns AI on', async () => {
    const view = await mountBare(false)
    await click(toggle())
    const sheet = byTestId('ai-consent-sheet')
    expect(sheet?.textContent).toContain(aiKo.aiConsentTitle)
    expect(sheet?.textContent).toContain(aiKo.aiConsentBody)
    expect(view.updates).toEqual([])
    expect(toggle().checked).toBe(false)

    await click(byTestId('ai-consent-confirm'))
    expect(view.updates).toEqual([{ aiEnabled: true }])
    expect(toggle().checked).toBe(true)
    expect(byTestId('ai-consent-sheet')).toBeNull()
  })

  it('stays off when consent is declined, and asks again the next time', async () => {
    const view = await mountBare(false)
    await click(toggle())
    await click(byTestId('ai-consent-cancel'))
    expect(view.updates).toEqual([])
    expect(view.prefs().aiEnabled).toBe(false)
    expect(toggle().checked).toBe(false)
    expect(byTestId('ai-consent-sheet')).toBeNull()

    await click(toggle())
    expect(byTestId('ai-consent-sheet')).not.toBeNull()
  })

  it('turns off at once when no AI work is going', async () => {
    const view = await mountBare()
    await click(toggle())
    expect(view.prefs().aiEnabled).toBe(false)
    expect(byTestId('ai-stop-off-sheet')).toBeNull()
  })

  it('asks "stop and turn off?" while a run is going; confirming stops and saves off', async () => {
    const stop = vi.fn(() => publishMobileAiRunState({ running: false, queued: 0 }))
    const unregister = registerMobileAiStopAll(stop)
    try {
      const view = await mountBare()
      act(() => publishMobileAiRunState({ running: true, queued: 0 }))
      await click(toggle())
      expect(byTestId('ai-stop-off-sheet')?.textContent).toContain(aiKo.aiStopOffTitle)
      expect(view.prefs().aiEnabled).toBe(true)
      expect(toggle().checked).toBe(true)

      await click(byTestId('ai-stop-off-confirm'))
      expect(stop).toHaveBeenCalledTimes(1)
      expect(view.updates).toEqual([{ aiEnabled: false }])
      expect(view.prefs().aiEnabled).toBe(false)
      expect(byTestId('ai-stop-off-sheet')).toBeNull()
    } finally {
      unregister()
    }
  })

  it('asks too when only queued messages wait', async () => {
    const view = await mountBare()
    act(() => publishMobileAiRunState({ running: false, queued: 2 }))
    await click(toggle())
    expect(byTestId('ai-stop-off-sheet')).not.toBeNull()
    expect(view.prefs().aiEnabled).toBe(true)
  })

  it('cancel and Back keep AI on and stop nothing', async () => {
    const stop = vi.fn()
    const unregister = registerMobileAiStopAll(stop)
    try {
      const view = await mountBare()
      act(() => publishMobileAiRunState({ running: true, queued: 1 }))
      await click(toggle())
      await click(byTestId('ai-stop-off-cancel'))
      expect(byTestId('ai-stop-off-sheet')).toBeNull()
      expect(view.prefs().aiEnabled).toBe(true)
      expect(toggle().checked).toBe(true)

      await click(toggle())
      expect(byTestId('ai-stop-off-sheet')).not.toBeNull()
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      })
      expect(byTestId('ai-stop-off-sheet')).toBeNull()
      expect(view.prefs().aiEnabled).toBe(true)
      expect(stop).not.toHaveBeenCalled()
      expect(view.updates).toEqual([])
    } finally {
      unregister()
      stopAllMobileAi()
    }
  })

  it('turning back on asks for consent again', async () => {
    const view = await mountBare()
    await click(toggle())
    await click(toggle())
    expect(view.prefs().aiEnabled).toBe(false)
    await click(byTestId('ai-consent-confirm'))
    expect(view.prefs().aiEnabled).toBe(true)
  })
})

const BASE = 'https://ai.home.example/v1'

async function openCustom() {
  await click(byTestId('ai-custom-trigger'))
}

describe('the device key store out of reach', () => {
  const KEYSTORE_REFUSAL = {
    code: 'INTERNAL_ERROR',
    messageKey: 'mobile.vault.keystoreUnavailable',
  }

  it('says so in the key status place instead of showing keys as missing', async () => {
    await mountBare(true, { aiSettings: { ...EMPTY_SNAPSHOT, keyStoreUnavailable: true } })
    expect(byTestId('ai-keystore-unavailable')?.textContent).toBe(aiKo.aiKeyStoreUnavailable)
  })

  it('shows nothing of it when the key store answers', async () => {
    await mountBare(true)
    expect(byTestId('ai-keystore-unavailable')).toBeNull()
  })

  it('shows nothing of it while AI is off', async () => {
    await mountBare(false, { aiSettings: { ...EMPTY_SNAPSHOT, keyStoreUnavailable: true } })
    expect(byTestId('ai-keystore-unavailable')).toBeNull()
    expect(document.body.textContent).not.toContain(aiKo.aiKeyStoreUnavailable)
  })

  it('does not present the ChatGPT error as a sign-in failure', async () => {
    await mountBare(true, {
      aiSettings: { ...EMPTY_SNAPSHOT, chatgptVisible: true, keyStoreUnavailable: true },
      chatgptStatus: { state: 'error' },
    })
    const card = byTestId('settings-chatgpt-card')
    expect(card?.textContent).toContain(aiKo.aiKeyStoreUnavailable)
    expect(card?.textContent).not.toContain('error')
    expect(card?.textContent).not.toContain(ko.settingsChatgptContinue)
  })

  it('shows a short reason when a key save is refused', async () => {
    await mountBare(true, {
      onValidateAndSaveKey: async () => {
        throw KEYSTORE_REFUSAL
      },
    })
    await click(
      Array.from(document.querySelectorAll('.mobile-accordion-trigger')).find((b) =>
        b.textContent?.includes('OpenAI'),
      ) ?? null,
    )
    await typeInto(document.querySelector('.mobile-key-form input'), 'sk-test')
    await click(
      Array.from(document.querySelectorAll('.mobile-key-form button')).find(
        (b) => !(b as HTMLButtonElement).disabled,
      ) ?? null,
    )
    const alert = document.querySelector('.mobile-inline-alert[role="alert"]')
    expect(alert?.textContent).toBe(aiKo.aiKeyStoreSaveBlocked)
    expect(document.body.textContent).not.toContain('sk-test')
  })

  it('shows the same reason when the self-hosted server save is refused', async () => {
    const fake = makeSettingsFake()
    await mountSettings(fake)
    const transport = fake.client.transport
    const invoke = transport.invoke.bind(transport)
    transport.invoke = (async (command: string, args?: Record<string, unknown>) => {
      if (command === 'mobile_ai_set_custom_endpoint') throw KEYSTORE_REFUSAL
      return invoke(command, args)
    }) as typeof transport.invoke
    await openCustom()
    await typeInto(byTestId('ai-custom-url'), 'https://ai.home.example/v1')
    await click(byTestId('ai-custom-save'))
    expect(byTestId('ai-custom-reason')?.textContent).toBe(aiKo.aiKeyStoreSaveBlocked)
  })
})

const moreRow = () => byTestId<HTMLButtonElement>('settings-more-providers')!
const rowNames = () =>
  Array.from(
    byTestId('settings-byok-section')!.querySelectorAll('.mobile-accordion-title'),
    (el) => el.textContent,
  )

describe('desktop API-key providers', () => {
  it('lists the desktop providers in settings and matches the native relay destinations', async () => {
    await mountBare()
    const desktop = AI_PROVIDERS.filter(
      ({ id }) => id !== 'custom' && getProviderAdapter(id).capabilities.auth === 'api-key',
    )
    await click(moreRow())
    const front = ['openrouter', 'gemini', 'anthropic', 'openai']
    expect(rowNames()).toEqual([
      // a key of the person's own, all in one list: the four first ones, then PC's order
      ...front.map((first) => desktop.find(({ id }) => id === first)!.label),
      ko.settingsFewerProviders,
      ...desktop.filter(({ id }) => !front.includes(id)).map(({ label }) => label),
    ])

    const nativeSettings = readFileSync(
      resolve(import.meta.dirname, '../src-tauri/src/ai/settings.rs'),
      'utf8',
    )
    const nativeHosts = Object.fromEntries([
      ...Array.from(
        nativeSettings.matchAll(/CloudProvider::new\(\s*"([^"]+)",\s*"([^"]+)"/g),
        ([, id, host]) => [id, host],
      ),
      ...Array.from(nativeSettings.matchAll(/CloudProvider::opencode\(\s*"([^"]+)"/g), ([, id]) => [
        id,
        'opencode.ai',
      ]),
    ])
    const desktopHosts = Object.fromEntries(
      desktop.map(({ id, defaultModel }) => {
        const { baseUrl } = getProviderAdapter(id).resolveEndpoint({
          apiKey: '',
          model: defaultModel,
        })
        return [id, new URL(baseUrl).hostname]
      }),
    )
    expect(nativeHosts).toEqual(desktopHosts)
  })

  it('shows a free-only OpenRouter key and a Gemini key saved before as connected, each on its row', async () => {
    await mountBare(true, {
      aiSettings: {
        ...EMPTY_SNAPSHOT,
        selectedProvider: 'openrouter',
        configuredProviders: {
          openrouter: { hasKey: true, freeOnly: true, models: [] },
          gemini: { hasKey: true, models: [] },
        },
      },
    })
    const rows = [...byTestId('settings-byok-section')!.querySelectorAll('.mobile-accordion-item')]
    const connected = rows
      .filter((row) => row.querySelector('.mobile-badge'))
      .map((row) => ({
        name: row.querySelector('.mobile-accordion-title')?.textContent,
        inUse: row.querySelector('.mobile-badge-ok') !== null,
      }))
    const gemini = AI_PROVIDERS.find(({ id }) => id === 'gemini')!.label
    expect(connected).toHaveLength(2)
    expect(connected).toContainEqual({ name: 'OpenRouter', inUse: true })
    expect(connected).toContainEqual({ name: gemini, inUse: false })
  })

  it('stores an OpenCode Go key without selecting it, then uses it on explicit selection', async () => {
    const fake = makeSettingsFake({
      validatedModels: ['text-embedding-3-small', 'gpt-6-luna', 'kimi-k3'],
    })
    await mountSettings(fake)
    await click(moreRow())
    const section = byTestId('settings-byok-section')!
    const trigger = [...section.querySelectorAll('button')].find(
      (button) => button.textContent === 'OpenCode Go',
    )!
    const row = trigger.parentElement!
    await click(trigger)
    await typeInto(row.querySelector('input[type="password"]'), 'test-go-key')
    await click(row.querySelector('.mobile-key-form button'))
    expect(commandsNamed(fake, 'mobile_ai_validate_key')).toEqual([
      expect.objectContaining({
        args: expect.objectContaining({ provider: 'opencode-go', apiKey: 'test-go-key' }),
      }),
    ])
    expect(commandsNamed(fake, 'mobile_set_ai_settings')).toEqual([
      expect.objectContaining({
        args: expect.objectContaining({
          modelPatch: { provider: 'opencode-go', model: 'kimi-k3' },
        }),
      }),
    ])
    expect(fake.snapshot.selectedProvider).toBe('auto')
    expect(fake.snapshot.configuredProviders['opencode-go']).toEqual({ hasKey: true, models: [] })

    await click(row.querySelector('.mobile-row-actions button'))
    expect(fake.snapshot.selectedProvider).toBe('opencode-go')
  })
})

describe('the folded part of the provider list', () => {
  const FIRST = ['OpenRouter', 'Gemini', 'Claude', 'OpenAI']
  const SERVER = aiKo.aiModelCustomServer
  const total = AI_PROVIDERS.filter(
    ({ id }) => id !== 'custom' && getProviderAdapter(id).capabilities.auth === 'api-key',
  ).length
  const more = (count: number) => ko.settingsMoreProviders.replace('{count}', String(count))
  const keyFor = (provider: string, selected = 'auto'): MobileAiSettingsSnapshot => ({
    ...EMPTY_SNAPSHOT,
    selectedProvider: selected,
    configuredProviders: { [provider]: { hasKey: true, models: [] } },
  })

  it('starts folded, with four providers, the own server and one row for the rest', async () => {
    await mountSettings(makeSettingsFake())
    expect(rowNames()).toEqual([...FIRST, SERVER, more(total - 4)])
    expect(moreRow().getAttribute('aria-expanded')).toBe('false')
    await click(moreRow())
    expect(moreRow().getAttribute('aria-expanded')).toBe('true')
    expect(moreRow().textContent).toBe(ko.settingsFewerProviders)
    expect(rowNames()).toHaveLength(total + 2)
    await click(moreRow())
    expect(rowNames()).toEqual([...FIRST, SERVER, more(total - 4)])
  })

  it('never folds away a provider with a key or the one in use', async () => {
    const fake = makeSettingsFake({ snapshot: keyFor('mistral', 'xai') })
    await mountSettings(fake)
    expect(rowNames()).toEqual([...FIRST, 'Grok', 'Mistral', SERVER, more(total - 6)])
    expect(commandsNamed(fake, 'mobile_set_ai_settings')).toEqual([])
  })

  it('moves no row when a key is saved in the open list, and keeps it shown once folded', async () => {
    const fake = makeSettingsFake({ validatedModels: ['deepseek-chat'] })
    await mountSettings(fake)
    await click(moreRow())
    const before = rowNames()
    const row = [...document.querySelectorAll('.mobile-accordion-item')].find(
      (item) => item.querySelector('.mobile-accordion-title')?.textContent === 'DeepSeek',
    )!
    await click(row.querySelector('.mobile-accordion-trigger'))
    await typeInto(row.querySelector('input[type="password"]'), 'test-key')
    await click(row.querySelector('.mobile-key-form button'))
    expect(fake.snapshot.configuredProviders.deepseek?.hasKey).toBe(true)
    expect(rowNames()).toEqual(before)
    expect(row.isConnected).toBe(true)
    await click(moreRow())
    expect(rowNames()).toEqual([...FIRST, 'DeepSeek', SERVER, more(total - 5)])
  })

  it('keeps a row in its place after its key is removed', async () => {
    const fake = makeSettingsFake({ snapshot: keyFor('mistral') })
    await mountSettings(fake)
    const before = rowNames()
    const row = [...document.querySelectorAll('.mobile-accordion-item')].find(
      (item) => item.querySelector('.mobile-accordion-title')?.textContent === 'Mistral',
    )!
    await click(row.querySelector('.mobile-accordion-trigger'))
    // asks first, naming the provider; cancel keeps the key
    await click(row.querySelector('.mobile-btn-danger-text'))
    expect(byTestId('ai-key-remove-sheet')?.textContent).toContain('Mistral')
    await click(byTestId('ai-key-remove-cancel'))
    expect(fake.snapshot.configuredProviders.mistral?.hasKey).toBe(true)
    await click(row.querySelector('.mobile-btn-danger-text'))
    await click(byTestId('ai-key-remove-confirm'))
    expect(fake.snapshot.configuredProviders.mistral?.hasKey).toBeFalsy()
    expect(rowNames()).toEqual(before)
  })
})

describe('free models only, inside the OpenRouter row', () => {
  const FREE = OPENROUTER_FREE_MODELS[0]!
  const PAID = 'anthropic/claude-sonnet-5'
  const saved = (freeOnly: boolean | undefined, model?: string): MobileAiSettingsSnapshot => ({
    ...EMPTY_SNAPSHOT,
    selectedProvider: 'openrouter',
    modelByProvider: model ? { openrouter: model } : {},
    configuredProviders: {
      openrouter: {
        hasKey: true,
        models: [FREE],
        ...(freeOnly === undefined ? {} : { freeOnly }),
      },
    },
  })
  const row = () =>
    [...byTestId('settings-byok-section')!.querySelectorAll('.mobile-accordion-item')].find(
      (item) => item.querySelector('.mobile-accordion-title')?.textContent === 'OpenRouter',
    )!
  const open = () => click(row().querySelector('.mobile-accordion-trigger'))
  const freeOnly = () => byTestId<HTMLInputElement>('openrouter-free-only')!
  const offered = (fake: { snapshot: MobileAiSettingsSnapshot }) =>
    mobileModelGroups(fake.snapshot).find((group) => group.provider === 'openrouter')!.models

  it('is on for a new key: the key is saved for free models and no paid one is offered', async () => {
    const fake = makeSettingsFake({ validatedModels: [FREE] })
    await mountSettings(fake)
    await open()
    expect(freeOnly().checked).toBe(true)
    expect(freeOnly().getAttribute('aria-label')).toBe(ko.settingsOpenRouterFreeOnly)
    await typeInto(row().querySelector('input[type="password"]'), 'test-or-key')
    await click(row().querySelector('.mobile-key-form button'))
    expect(commandsNamed(fake, 'mobile_ai_validate_key')[0]!.args).toMatchObject({
      provider: 'openrouter',
      freeOnly: true,
    })
    expect(fake.snapshot.configuredProviders.openrouter?.freeOnly).toBe(true)
    expect(fake.snapshot.modelByProvider.openrouter).toBe(FREE)
    expect(offered(fake).every((id) => id.endsWith(':free'))).toBe(true)
    expect(mobileModelAllowed(fake.snapshot, 'openrouter', PAID)).toBe(false)
  })

  it('saves a new key for every model only when the person turned it off first', async () => {
    const fake = makeSettingsFake({ validatedModels: [PAID, FREE] })
    await mountSettings(fake)
    await open()
    await click(freeOnly())
    await typeInto(row().querySelector('input[type="password"]'), 'test-or-key')
    await click(row().querySelector('.mobile-key-form button'))
    expect(fake.snapshot.configuredProviders.openrouter?.freeOnly).toBe(false)
  })

  it.each([
    ['a free-only connection', true, FREE, true],
    ['an ordinary connection', false, PAID, false],
    ['a connection from before the switch', undefined, PAID, false],
  ] as const)('shows %s as it was saved and changes nothing', async (_, stored, model, checked) => {
    const fake = makeSettingsFake({ snapshot: saved(stored, model) })
    const before = fake.snapshot
    await mountSettings(fake)
    await open()
    expect(freeOnly().checked).toBe(checked)
    expect(fake.snapshot).toEqual(before)
    expect(commandsNamed(fake, 'mobile_set_ai_settings')).toEqual([])
  })

  it('turned off, keeps the key and the free model in use, and offers paid ones', async () => {
    const fake = makeSettingsFake({ snapshot: saved(true, FREE) })
    await mountSettings(fake)
    await open()
    await click(freeOnly())
    expect(commandsNamed(fake, 'mobile_set_ai_settings').map((c) => c.args)).toEqual([
      { openrouterFreeOnly: false },
    ])
    expect(fake.snapshot.configuredProviders.openrouter).toMatchObject({
      hasKey: true,
      freeOnly: false,
    })
    expect(fake.snapshot.modelByProvider.openrouter).toBe(FREE)
    expect(offered(fake)).toContain(PAID)
    expect(offered(fake)).toContain(FREE)
    expect(mobileModelAllowed(fake.snapshot, 'openrouter', PAID)).toBe(true)
  })

  it('turned off with no model saved, names a free one instead of the paid default', async () => {
    const fake = makeSettingsFake({ snapshot: saved(true) })
    await mountSettings(fake)
    await open()
    await click(freeOnly())
    expect(fake.snapshot.modelByProvider.openrouter).toBe(FREE)
  })

  it('turned on with a paid model, moves to a free one and says so', async () => {
    const fake = makeSettingsFake({ snapshot: saved(false, PAID) })
    await mountSettings(fake)
    await open()
    await click(freeOnly())
    expect(fake.snapshot.configuredProviders.openrouter?.freeOnly).toBe(true)
    expect(fake.snapshot.modelByProvider.openrouter).toBe(FREE)
    expect(byTestId('openrouter-free-note')?.textContent).toContain(FREE)
  })
})

describe('the self-hosted server row', () => {
  it('refuses an http address with the reason and saves nothing', async () => {
    const fake = makeSettingsFake()
    await mountSettings(fake)
    await openCustom()
    await typeInto(byTestId('ai-custom-url'), 'http://ai.home.example/v1')
    await click(byTestId('ai-custom-save'))
    expect(byTestId('ai-custom-reason')?.textContent).toBe(aiKo.aiCustomHttpsOnly)
    expect(fake.endpoint.baseUrl).toBeNull()
    expect(fake.relayStarts).toHaveLength(0)
    expect(commandsNamed(fake, 'mobile_set_ai_settings')).toHaveLength(0)
  })

  it('refuses a malformed address', async () => {
    const fake = makeSettingsFake()
    await mountSettings(fake)
    await openCustom()
    await typeInto(byTestId('ai-custom-url'), 'not a url')
    await click(byTestId('ai-custom-save'))
    expect(byTestId('ai-custom-reason')?.textContent).toBe(aiKo.aiCustomInvalidUrl)
    expect(fake.endpoint.baseUrl).toBeNull()
  })

  it('saves https, lists models through the relay with the placeholder, selects the server', async () => {
    const fake = makeSettingsFake({
      relay: () => ({
        status: 200,
        body: JSON.stringify({ data: [{ id: 'llama-local' }, { id: 'qwen-local' }] }),
      }),
    })
    await mountSettings(fake)
    await openCustom()
    await typeInto(byTestId('ai-custom-url'), BASE)
    await typeInto(byTestId('ai-custom-key'), 'sk-home-secret')
    expect(byTestId<HTMLInputElement>('ai-custom-key')?.type).toBe('password')
    await click(byTestId('ai-custom-save'))
    await settle()

    // the endpoint is saved before the list is read, so the relay allows its host
    const order = fake.commands.map((c) => c.command)
    expect(order.indexOf('mobile_ai_set_custom_endpoint')).toBeLessThan(
      order.indexOf('mobile_ai_relay_start'),
    )
    expect(fake.relayStarts).toHaveLength(1)
    const start = fake.relayStarts[0]!
    expect(start.url).toBe(`${BASE}/models`)
    expect(start.method).toBe('GET')
    expect(headerOf(start, 'authorization')).toBe('Bearer __sealed__:custom')
    expect(JSON.stringify(fake.relayStarts)).not.toContain('sk-home-secret')

    expect(fake.endpoint.model).toBe('llama-local')
    expect(fake.endpoint.models).toEqual(['llama-local', 'qwen-local'])
    expect(fake.snapshot.selectedProvider).toBe('custom')

    // connected: host and model shown, the key never
    expect(byTestId('ai-custom-host')?.textContent).toContain('ai.home.example')
    expect(byTestId('ai-custom-model-select')).not.toBeNull()
    expect(document.body.textContent).not.toContain('sk-home-secret')
    expect(byTestId('ai-custom-url')).toBeNull()
  })

  it('sends no auth header when no key is given', async () => {
    const fake = makeSettingsFake({
      relay: () => ({ status: 200, body: JSON.stringify({ data: [{ id: 'm1' }] }) }),
    })
    await mountSettings(fake)
    await openCustom()
    await typeInto(byTestId('ai-custom-url'), BASE)
    await click(byTestId('ai-custom-save'))
    await settle()
    expect(headerOf(fake.relayStarts[0]!, 'authorization')).toBeUndefined()
    expect(fake.snapshot.selectedProvider).toBe('custom')
  })

  it('keeps the endpoint when the list fails and takes a typed model', async () => {
    const fake = makeSettingsFake({
      relay: () => ({ fail: { code: 'NETWORK_ERROR', messageKey: 'mobile.ai.networkError' } }),
    })
    await mountSettings(fake)
    await openCustom()
    await typeInto(byTestId('ai-custom-url'), BASE)
    await click(byTestId('ai-custom-save'))
    await settle()

    expect(fake.endpoint.baseUrl).toBe(BASE)
    expect(fake.snapshot.selectedProvider).toBe('auto')
    expect(byTestId('ai-custom-list-failed')?.textContent).toBe(aiKo.aiCustomListFailed)
    expect(byTestId<HTMLButtonElement>('ai-custom-use')?.disabled).toBe(true)

    await typeInto(byTestId('ai-custom-model-input'), 'my-model')
    await click(byTestId('ai-custom-model-save'))
    await settle()
    expect(fake.endpoint.model).toBe('my-model')
    expect(fake.snapshot.selectedProvider).toBe('custom')
    expect(byTestId('ai-custom-model')?.textContent).toContain('my-model')
  })

  it('treats a non-JSON or empty list as a failure', async () => {
    const fake = makeSettingsFake({ relay: () => ({ status: 404, body: 'not here' }) })
    await mountSettings(fake)
    await openCustom()
    await typeInto(byTestId('ai-custom-url'), BASE)
    await click(byTestId('ai-custom-save'))
    await settle()
    expect(fake.endpoint.baseUrl).toBe(BASE)
    expect(byTestId('ai-custom-model-input')).not.toBeNull()
  })

  it('selects a saved server with [use] and forgets it with [clear]', async () => {
    const fake = makeSettingsFake({
      endpoint: { baseUrl: `${BASE}`, key: 'kept-secret', model: 'm1', models: ['m1', 'm2'] },
      snapshot: {
        ...EMPTY_SNAPSHOT,
        configuredProviders: { custom: { hasKey: true, models: ['m1', 'm2'] } },
        modelByProvider: { custom: 'm1' },
      } satisfies MobileAiSettingsSnapshot,
    })
    await mountSettings(fake)
    await openCustom()
    expect(byTestId('ai-custom-host')?.textContent).toContain('ai.home.example')
    expect(document.body.textContent).not.toContain('kept-secret')

    await choose(byTestId('ai-custom-model-select'), 'm2')
    expect(fake.endpoint.model).toBe('m2')

    await click(byTestId('ai-custom-use'))
    expect(fake.snapshot.selectedProvider).toBe('custom')

    // asks first; cancel forgets nothing
    await click(byTestId('ai-custom-clear'))
    await click(byTestId('ai-custom-clear-cancel'))
    expect(fake.endpoint.baseUrl).not.toBeNull()
    await click(byTestId('ai-custom-clear'))
    await click(byTestId('ai-custom-clear-confirm'))
    expect(commandsNamed(fake, 'mobile_ai_clear_custom_endpoint')).toHaveLength(1)
    expect(fake.endpoint.baseUrl).toBeNull()
    expect(fake.snapshot.selectedProvider).toBe('auto')
    expect(byTestId('ai-custom-url')).not.toBeNull()
  })

  it('is not drawn while AI is off', async () => {
    const fake = makeSettingsFake()
    await mountSettings(fake, { aiEnabled: false })
    expect(byTestId('ai-custom-server')).toBeNull()
    expect(byTestId('ai-tools-card')).toBeNull()
  })
})

const openaiMeta = AI_MEDIA_PROVIDERS.find((m) => m.id === 'openai')!
const geminiMeta = AI_MEDIA_PROVIDERS.find((m) => m.id === 'gemini')!

describe('the AI tool switches', () => {
  it('shows the internet switch on by default and saves turning it off', async () => {
    const fake = makeSettingsFake()
    await mountSettings(fake)
    const internet = byTestId<HTMLInputElement>('ai-tools-internet-toggle')!
    expect(internet.checked).toBe(true)
    await click(internet)
    expect(commandsNamed(fake, 'mobile_ai_set_tool_settings').at(-1)?.args).toEqual({
      internetTools: false,
    })
    expect(fake.toolSettings.internetTools).toBe(false)
    expect(byTestId<HTMLInputElement>('ai-tools-internet-toggle')!.checked).toBe(false)
  })

  it('keeps picture making off and disabled, with the reason, when no image provider is ready', async () => {
    const fake = makeSettingsFake()
    await mountSettings(fake)
    const image = byTestId<HTMLInputElement>('ai-tools-image-toggle')!
    expect(image.checked).toBe(false)
    expect(image.disabled).toBe(true)
    expect(byTestId('ai-tools-image-unavailable')?.textContent).toBe(aiKo.aiToolsImageNoProvider)
    await click(image)
    expect(commandsNamed(fake, 'mobile_ai_set_tool_settings')).toHaveLength(0)
  })

  it('turns picture making on with the chosen provider and a catalog model', async () => {
    const fake = makeSettingsFake({
      toolSettings: { ...TOOLS_DEFAULT, imageProvidersReady: ['gemini', 'openai'] },
    })
    await mountSettings(fake)
    const providers = [
      ...byTestId<HTMLSelectElement>('ai-tools-image-provider')!.querySelectorAll('option'),
    ].map((o) => o.value)
    expect(providers).toEqual(['gemini', 'openai'])
    expect(providers).not.toContain('openrouter')

    await choose(byTestId('ai-tools-image-provider'), 'openai')
    const models = [
      ...byTestId<HTMLSelectElement>('ai-tools-image-model')!.querySelectorAll('option'),
    ].map((o) => o.value)
    expect(models).toEqual(openaiMeta.imageModels)
    const pick = openaiMeta.imageModels[1]!
    await choose(byTestId('ai-tools-image-model'), pick)
    // choosing alone turns nothing on
    expect(commandsNamed(fake, 'mobile_ai_set_tool_settings')).toHaveLength(0)

    await click(byTestId('ai-tools-image-toggle'))
    expect(commandsNamed(fake, 'mobile_ai_set_tool_settings').at(-1)?.args).toEqual({
      imageGeneration: true,
      imageProvider: 'openai',
      imageModel: pick,
    })
    expect(fake.toolSettings.imageGeneration).toBe(true)
    expect(byTestId<HTMLInputElement>('ai-tools-image-toggle')!.checked).toBe(true)

    // turning it off again saves only the switch
    await click(byTestId('ai-tools-image-toggle'))
    expect(commandsNamed(fake, 'mobile_ai_set_tool_settings').at(-1)?.args).toEqual({
      imageGeneration: false,
    })
  })

  it('starts from the saved provider and model', async () => {
    const saved = geminiMeta.imageModels[2]!
    const fake = makeSettingsFake({
      toolSettings: {
        ...TOOLS_DEFAULT,
        imageGeneration: true,
        imageProvider: 'gemini',
        imageModel: saved,
        imageProvidersReady: ['gemini'],
      },
    })
    await mountSettings(fake)
    expect(byTestId<HTMLSelectElement>('ai-tools-image-provider')!.value).toBe('gemini')
    expect(byTestId<HTMLSelectElement>('ai-tools-image-model')!.value).toBe(saved)
    expect(byTestId<HTMLInputElement>('ai-tools-image-toggle')!.checked).toBe(true)

    // while on, another model is saved at once
    const other = geminiMeta.imageModels[0]!
    await choose(byTestId('ai-tools-image-model'), other)
    expect(commandsNamed(fake, 'mobile_ai_set_tool_settings').at(-1)?.args).toEqual({
      imageProvider: 'gemini',
      imageModel: other,
    })
    expect(fake.toolSettings.imageModel).toBe(other)
  })

  it("shows Rust's refusal as a reason and stays off", async () => {
    const fake = makeSettingsFake({
      // the key went away after the list was read: Rust refuses
      toolSettings: { ...TOOLS_DEFAULT, imageProvidersReady: ['openai'] },
    })
    await mountSettings(fake)
    fake.toolSettings = { ...fake.toolSettings, imageProvidersReady: [] }
    await click(byTestId('ai-tools-image-toggle'))
    expect(byTestId('ai-tools-reason')?.textContent).toBe(aiKo.aiToolsErrProviderNoKey)
    expect(fake.toolSettings.imageGeneration).toBe(false)
    expect(byTestId<HTMLInputElement>('ai-tools-image-toggle')!.checked).toBe(false)
  })

  it('uses the base dictionary only for its own existing keys', () => {
    // the new keys must not shadow the base dictionary
    for (const key of Object.keys(aiKo)) expect(Object.keys(ko)).not.toContain(key)
  })
})
