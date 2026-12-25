/**
 * One turn on the free AI: the OpenAI-compatible protocol, sent through the
 * process's free AI client (install token, answer codes, quota). Node-only:
 * the client is the main process's.
 *
 * - Nothing is sent while the free AI is off in the main process, whatever
 *   the request's settings say.
 * - No image goes on this path: the model refuses them. An image dropped from
 *   the conversation is reported (`onInputTruncated`), never dropped silently.
 * - The service's fixed "documents only" sentence is not shown as an answer:
 *   the turn fails with `off_topic` and the screens word it in their language.
 * - A long run is fitted inside the service's limits before it is sent
 *   (`fitFreePartnerRequest`): the oldest tool steps are left out.
 */
import type { AgentMessage, AgentToolDef } from '@genoffice/agent-core'
import {
  FREE_PARTNER_MODEL_ID,
  createFreePartnerOffTopicFilter,
  isFreePartnerOffTopicAnswer,
} from '../free-partner'
import { chatOpenAiCompatible, streamOpenAiCompatible } from '../protocols/openai-compatible'
import type { StreamCallbacks } from '../protocols/shared'
import { AiRunError } from '../run-error'
import type { AiChatResponse, AiProviderConfig } from '../types'
import type { StreamWatchdog } from '../watchdog'
import { freePartnerClient, freePartnerStop, type FreePartnerClient } from './client'
import { fitFreePartnerRequest } from './fit'

/** the most every answer may take: sent as `max_tokens`. 4096 cut long answers off (2026-12) */
export const FREE_PARTNER_MAX_OUTPUT_TOKENS = 16384

/**
 * Sent with every request: left out, the service thinks at `none` and edits
 * loop on the same search (2026-12). `low` keeps the thinking inside the
 * output cap above.
 */
export const FREE_PARTNER_REASONING_EFFORT = 'low'
const REASONING_BODY = { reasoning_effort: FREE_PARTNER_REASONING_EFFORT }

function enabledClient(): FreePartnerClient {
  const client = freePartnerClient()
  if (!client || !client.isEnabled()) {
    throw new AiRunError('not-connected', 'The free AI is turned off.')
  }
  return client
}

/** the conversation without images; `dropped` when any was taken out */
export function withoutImages(messages: AgentMessage[]): {
  messages: AgentMessage[]
  dropped: boolean
} {
  let dropped = false
  const out = messages.map((m) => {
    if (m.role !== 'user' || !m.images?.length) return m
    dropped = true
    const { images: _images, ...rest } = m
    return rest
  })
  return { messages: dropped ? out : messages, dropped }
}

function requestOf(client: FreePartnerClient, config: AiProviderConfig) {
  return {
    baseUrl: `${client.baseUrl}/v1`,
    // the key stays empty: the client puts the token in
    config: { ...config, apiKey: '', model: FREE_PARTNER_MODEL_ID },
    chatFetch: (wd: StreamWatchdog, _url: string, init: RequestInit) =>
      client.chat(init, () => wd.touch()),
  }
}

export async function streamFreePartner(
  config: AiProviderConfig,
  system: string,
  messages: AgentMessage[],
  tools: AgentToolDef[],
  maxTokens: number,
  cb: StreamCallbacks,
): Promise<void> {
  const client = enabledClient()
  const stripped = withoutImages(messages)
  if (stripped.dropped) cb.onInputTruncated?.()
  const fitted = fitFreePartnerRequest(system, stripped.messages, tools)
  if (fitted.foldedSteps > 0) {
    console.info(`[free-ai] left out ${fitted.foldedSteps} earlier tool steps to fit the request`)
  }
  const request = requestOf(client, config)
  // the service's fixed "documents only" sentence never reaches the screen, even for a moment
  const filter = createFreePartnerOffTopicFilter((text) => cb.onDelta(text))
  await streamOpenAiCompatible(
    request.baseUrl,
    request.config,
    system,
    fitted.messages,
    tools,
    Math.min(maxTokens, FREE_PARTNER_MAX_OUTPUT_TOKENS),
    { ...cb, onDelta: (text) => filter.push(text) },
    { chatFetch: request.chatFetch, bodyExtras: REASONING_BODY },
  )
  filter.end()
  if (filter.found) throw freePartnerStop('off_topic')
}

export async function chatFreePartner(
  wd: StreamWatchdog,
  config: AiProviderConfig,
  system: string,
  user: string,
): Promise<AiChatResponse> {
  const client = enabledClient()
  const request = requestOf(client, config)
  const result = await chatOpenAiCompatible(wd, request.baseUrl, request.config, system, user, {
    chatFetch: request.chatFetch,
    maxTokens: FREE_PARTNER_MAX_OUTPUT_TOKENS,
    bodyExtras: REASONING_BODY,
  })
  if (result.ok && isFreePartnerOffTopicAnswer(result.content ?? ''))
    throw freePartnerStop('off_topic')
  return result
}
