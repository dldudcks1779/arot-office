import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FREE_AI_IPC_CHANNELS } from '@genoffice/ai-provider/browser'
import { defaultAiSettings } from '@genoffice/ai-provider'
import type { AiSettings } from '@genoffice/ai-provider/browser'
import { registerFreeAiIpc } from '../src/main/free-ai-ipc'

const { handle, connectOpenRouter } = vi.hoisted(() => ({
  handle: vi.fn(),
  connectOpenRouter: vi.fn(),
}))
vi.mock('electron', () => ({ ipcMain: { handle }, shell: { openExternal: vi.fn() } }))
vi.mock('@genoffice/electron-utils', () => ({ safeExternalUrl: vi.fn() }))
vi.mock('@genoffice/electron-utils/app-choice', () => ({ aiFeaturesOn: () => true }))
vi.mock('@genoffice/ai-provider/free-connect', () => ({
  connectOpenRouter,
  connectGemini: vi.fn(),
  openRouterFreeQuota: vi.fn(),
}))

describe('browser API key setup', () => {
  const model = 'nvidia/nemotron-3-ultra-550b-a55b:free'
  const link = () => {
    const call = handle.mock.calls.find(([channel]) => channel === FREE_AI_IPC_CHANNELS.connect)
    return call![1]({ sender: {} }, { provider: 'openrouter', activate: false })
  }
  let settings: AiSettings
  const writeSettings = vi.fn((_next: AiSettings) => true)

  beforeEach(() => {
    vi.clearAllMocks()
    settings = { ...defaultAiSettings(), provider: 'chatgpt' }
    connectOpenRouter.mockResolvedValue({ ok: true, apiKey: 'sk-or-v1-test', model })
    registerFreeAiIpc({ readSettings: () => settings, writeSettings, windowFor: () => undefined })
  })

  it('saves the free model and key without activating the provider', async () => {
    await expect(link()).resolves.toEqual({ ok: true, provider: 'openrouter', model })
    expect(writeSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'chatgpt',
        providers: expect.objectContaining({
          openrouter: expect.objectContaining({ apiKey: 'sk-or-v1-test', model }),
        }),
      }),
    )
  })

  it.each([{ apiKey: 'sk-or-v1-existing' }, { baseUrl: 'https://custom.example/v1' }])(
    'preserves an OpenRouter key or address saved during sign-in',
    async (patch) => {
      connectOpenRouter.mockImplementationOnce(async () => {
        settings.providers.openrouter = { apiKey: '', model, ...patch }
        return { ok: true, apiKey: 'sk-or-v1-test', model }
      })
      await expect(link()).resolves.toEqual({ ok: false, reason: 'cancelled' })
      expect(writeSettings).not.toHaveBeenCalled()
    },
  )
})
