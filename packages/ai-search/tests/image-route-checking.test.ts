// A picture asked for while the subscription programs are still being checked: the tool
// is offered, waits for the answer, and neither says "unavailable" too early nor spends a
// key while the plan is about to answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@genoffice/ai-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider')>()),
  generateImageWithProvider: vi.fn(),
}))

import {
  defaultAiSettings,
  generateImageWithProvider,
  setCodexImageGenerationAvailable,
  type AiSettings,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider'
import {
  registerAntigravityImageGenerator,
  type AntigravityImageGenerator,
} from '../src/antigravity-image-generator'
import { registerCodexImageGenerator, type CodexImageGenerator } from '../src/codex-image-generator'
import { generateImageTool } from '../src/media-tools'
import {
  registerSubscriptionStatusSettler,
  settledSubscriptionStatuses,
  type SubscriptionStatusSettler,
} from '../src/subscription-settler'
import { aiToolCapabilities } from '../src/tool-capabilities'
import { keyMedia, status, writeSettings } from './routing-helpers'

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
const keyGen = vi.mocked(generateImageWithProvider)
const codexGen = vi.fn<CodexImageGenerator['generate']>()
const antigravityGen = vi.fn<AntigravityImageGenerator>()
const settler = vi.fn<SubscriptionStatusSettler>()

type State = Parameters<typeof status>[1]
const statuses = (codex: State, antigravity: State): AiSubscriptionStatuses => ({
  codex: status('codex', codex),
  antigravity: status('antigravity', antigravity),
})
const screen = (codex: State, antigravity: State) => ({
  path: 'screen' as const,
  statuses: statuses(codex, antigravity),
})
const draw = (
  context: ReturnType<typeof screen>,
  media?: ReturnType<typeof keyMedia>,
  signal?: AbortSignal,
) =>
  generateImageTool(
    writeSettings(media ? { media } : {}),
    { prompt: 'a cat' },
    { context, ...(signal ? { signal } : {}) },
  )
const imageRoute = (
  context: Parameters<typeof aiToolCapabilities>[1],
  media?: ReturnType<typeof keyMedia>,
) =>
  aiToolCapabilities({ ...defaultAiSettings(), ...(media ? { media } : {}) } as AiSettings, context)
    .imageGeneration

beforeEach(() => {
  vi.resetAllMocks()
  const image = { kind: 'image' as const, bytes: PNG, mime: 'image/png' }
  keyGen.mockResolvedValue({ bytes: PNG, mime: 'image/png' })
  codexGen.mockResolvedValue(image)
  antigravityGen.mockResolvedValue(image)
  setCodexImageGenerationAvailable(true)
  registerCodexImageGenerator({ generate: codexGen, models: async () => [] })
  registerAntigravityImageGenerator(antigravityGen)
  registerSubscriptionStatusSettler(settler)
})

afterEach(() => {
  setCodexImageGenerationAvailable(false)
  registerCodexImageGenerator(null)
  registerAntigravityImageGenerator(null)
  registerSubscriptionStatusSettler(null)
})

describe('pictures while the subscription programs are checked', () => {
  it('offers the tool and says the program is still checked', () => {
    expect(imageRoute(screen('checking', 'checking'))).toEqual({
      available: true,
      route: 'subscription',
      provider: 'codex',
      checking: true,
    })
    expect(imageRoute(screen('not-installed', 'checking')).provider).toBe('antigravity')
    // the first check failed and runs once more
    const again = screen('not-installed', 'error')
    again.statuses.antigravity!.rechecking = true
    expect(imageRoute(again)).toMatchObject({ provider: 'antigravity', checking: true })
  })

  it('promises nothing once the programs have answered, or where nobody can wait', () => {
    expect(imageRoute(screen('not-installed', 'signed-out')).available).toBe(false)
    expect(imageRoute({ ...screen('checking', 'checking'), path: 'headless' }).available).toBe(
      false,
    )
    registerSubscriptionStatusSettler(null)
    expect(imageRoute(screen('checking', 'checking')).available).toBe(false)
  })

  it('waits for Codex and draws there, without waiting for Antigravity as well', async () => {
    settler.mockResolvedValue(statuses('ready', 'checking'))
    expect((await draw(screen('checking', 'checking'))).url).toMatch(/^file:/)
    expect(settler.mock.calls).toEqual([[['codex']]])
    expect(codexGen).toHaveBeenCalledTimes(1)
    expect(antigravityGen).not.toHaveBeenCalled()
  })

  it('goes on to Antigravity when Codex turns out not to be there', async () => {
    settler
      .mockResolvedValueOnce(statuses('not-installed', 'checking'))
      .mockResolvedValueOnce(statuses('not-installed', 'ready'))
    expect((await draw(screen('checking', 'checking'))).url).toMatch(/^file:/)
    expect(settler.mock.calls).toEqual([[['codex']], [['antigravity']]])
    expect(antigravityGen).toHaveBeenCalledTimes(1)
  })

  it('waits for Antigravity after a free ChatGPT plan had no image tool', async () => {
    codexGen.mockResolvedValue({ kind: 'unavailable', reason: 'free-plan', message: 'free' })
    settler.mockResolvedValue(statuses('ready', 'ready'))
    expect((await draw(screen('ready', 'checking'))).url).toMatch(/^file:/)
    expect(settler.mock.calls).toEqual([[['antigravity']]])
    expect(antigravityGen).toHaveBeenCalledTimes(1)
  })

  it('does not spend a key while the plan is still checked', async () => {
    const media = keyMedia({ imageProvider: 'codex' }, 'openai')
    expect(imageRoute(screen('checking', 'signed-out'), media)).toMatchObject({
      route: 'subscription',
      provider: 'codex',
    })
    settler.mockResolvedValue(statuses('ready', 'signed-out'))
    await draw(screen('checking', 'signed-out'), media)
    expect(codexGen).toHaveBeenCalledTimes(1)
    expect(keyGen).not.toHaveBeenCalled()
  })

  it('waits for nothing when the user selected a key provider', async () => {
    const media = keyMedia({ imageProvider: 'openai' }, 'openai')
    await draw(screen('checking', 'checking'), media)
    expect(settler).not.toHaveBeenCalled()
    expect(keyGen).toHaveBeenCalledTimes(1)
  })

  it('says "unavailable" when no program can make a picture after all', async () => {
    settler.mockResolvedValue(statuses('signed-out', 'not-installed'))
    const result = await draw(screen('checking', 'checking'))
    expect(result.errorCode).toBe('unavailable')
    expect(settler).toHaveBeenCalledTimes(1)
  })

  it('ends when the check fails, never answers, or the person stops', async () => {
    settler.mockRejectedValue(new Error('no answer'))
    expect((await draw(screen('checking', 'signed-out'))).errorCode).toBe('unavailable')

    settler.mockReturnValue(new Promise(() => undefined))
    expect(await settledSubscriptionStatuses(['codex'], undefined, 5)).toBeNull()

    const controller = new AbortController()
    const waiting = draw(screen('checking', 'signed-out'), undefined, controller.signal)
    controller.abort()
    expect((await waiting).url).toBeUndefined()
    expect(codexGen).not.toHaveBeenCalled()
  })
})
