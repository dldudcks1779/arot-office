import { describe, expect, it } from 'vitest'
import { getMobileAiCustomEndpoint } from '../src/ai-bridge'
import { createMobileClient, type MobileTransport } from '../src/transport'

// The AI vault commands (spec 2.3, 2.4): the startup check and its acknowledgement carry
// flags only, and the key store state reaches the screen through the snapshot fields.

function makeTransport(answers: Record<string, unknown>) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args })
      if (!(command in answers)) throw { code: 'INTERNAL_ERROR', messageKey: 'test.unknown' }
      return answers[command] as T
    },
    async listen() {
      return () => {}
    },
  }
  return { client: createMobileClient(transport), calls }
}

describe('AI vault commands', () => {
  it('asks Rust for the vault check with no arguments and passes its flags through', async () => {
    const { client, calls } = makeTransport({
      mobile_ai_vault_check: { resetNoticePending: true, keyStoreUnavailable: false },
    })
    await expect(client.aiVaultCheck()).resolves.toEqual({
      resetNoticePending: true,
      keyStoreUnavailable: false,
    })
    expect(calls).toEqual([{ command: 'mobile_ai_vault_check', args: undefined }])
  })

  it('acknowledges the reset notice', async () => {
    const { client, calls } = makeTransport({ mobile_ai_ack_vault_reset_notice: { ok: true } })
    await expect(client.ackAiVaultResetNotice()).resolves.toEqual({ ok: true })
    expect(calls.map((c) => c.command)).toEqual(['mobile_ai_ack_vault_reset_notice'])
  })

  it('keeps keyStoreUnavailable on the settings snapshot and the self-hosted server view', async () => {
    const snapshot = {
      selectedProvider: 'auto',
      modelByProvider: {},
      configuredProviders: {},
      chatgptVisible: false,
      subscriptionNoticeVersion: 0,
      keyStoreUnavailable: true,
    }
    const endpoint = {
      baseUrl: 'https://ai.home.example/v1',
      hasKey: false,
      model: null,
      models: [],
      keyStoreUnavailable: true,
    }
    const { client } = makeTransport({
      mobile_get_ai_settings: snapshot,
      mobile_ai_get_custom_endpoint: endpoint,
    })
    expect((await client.getAiSettings()).keyStoreUnavailable).toBe(true)
    expect((await getMobileAiCustomEndpoint(client)).keyStoreUnavailable).toBe(true)
  })

  it('surfaces the key store refusal key unchanged', async () => {
    const transport: MobileTransport = {
      async invoke() {
        throw { code: 'INTERNAL_ERROR', messageKey: 'mobile.vault.keystoreUnavailable' }
      },
      async listen() {
        return () => {}
      },
    }
    const client = createMobileClient(transport)
    await expect(
      client.setAiSettings({ providerKeyPatch: { provider: 'openai', apiKey: 'sk-x' } }),
    ).rejects.toMatchObject({ messageKey: 'mobile.vault.keystoreUnavailable' })
  })
})
