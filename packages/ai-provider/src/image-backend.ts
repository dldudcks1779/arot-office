/**
 * Which backend a generate_image request starts on: the Codex subscription,
 * the Antigravity subscription (decision 0248) or a key provider. Pure and
 * browser-safe.
 *
 * The choice is made once, when the request starts. A request that fails
 * midway (a used-up limit, say) ends in its error; it is not retried on
 * another backend. The one exception is a ChatGPT plan without the image tool:
 * no picture was started there, so Antigravity may take the request.
 */
import { DEFAULT_AI_IMAGE_PROVIDER } from './legacy-settings'
import { AI_MEDIA_PROVIDERS, mediaConfigUsable, providerHasCapability } from './media'
import type {
  AiImageProviderSelection,
  AiMediaKeyProviderId,
  AiMediaProviderConfig,
  AiSettings,
  AiSubscriptionStatus,
} from './types'

let codexImageAvailable = false

/**
 * Called by the Codex image backend when it loads (`./codex-image`), so the
 * answer is "yes" exactly in the processes that can actually run it. A
 * process that never loads that module keeps the default `false`.
 */
export function setCodexImageGenerationAvailable(available: boolean): void {
  codexImageAvailable = available
}

/** Whether this build can generate images through the Codex subscription. Off until a backend registers. */
export function codexImageGenerationAvailable(): boolean {
  return codexImageAvailable
}

export type AiImageBackend =
  | { kind: 'codex' }
  | { kind: 'antigravity' }
  | { kind: 'key'; provider: AiMediaKeyProviderId; config: AiMediaProviderConfig }
  /** nothing can generate an image: the tool answers "unavailable" */
  | { kind: 'none' }

export interface AiImageBackendContext {
  /** Codex connection status; leave it out to treat the subscription as absent (a headless caller that may not use it) */
  codex?: AiSubscriptionStatus | undefined
  /** defaults to codexImageGenerationAvailable() */
  codexImageAvailable?: boolean | undefined
  /** Antigravity connection status; leave it out where Antigravity may not make pictures (a headless caller) */
  antigravity?: AiSubscriptionStatus | undefined
  /** this process can run the Antigravity image backend; defaults to false */
  antigravityImageAvailable?: boolean | undefined
}

type MediaSettings = Pick<AiSettings, 'media'> | null | undefined

function usableKeyConfig(
  settings: MediaSettings,
  id: unknown,
): { provider: AiMediaKeyProviderId; config: AiMediaProviderConfig } | null {
  const meta = AI_MEDIA_PROVIDERS.find((m) => m.id === id)
  if (!meta || !providerHasCapability(meta, 'image')) return null
  const provider = meta.id as AiMediaKeyProviderId
  const config = settings?.media?.providers?.[provider]
  if (!mediaConfigUsable(meta, config)) return null
  // custom endpoints ship no default image model: without one there is nothing to request
  if (!(config!.imageModel?.trim() || meta.defaultImageModel)) return null
  return { provider, config: config! }
}

/** Key providers able to generate an image right now, in catalog order */
export function configuredImageKeyProviders(settings: MediaSettings): AiMediaKeyProviderId[] {
  return AI_MEDIA_PROVIDERS.flatMap((meta) => {
    const usable = usableKeyConfig(settings, meta.id)
    return usable ? [usable.provider] : []
  })
}

/**
 * The image selection as the UI shows it. A removed, unknown or image-less
 * stored id reads as the default, and the default (the Codex subscription)
 * reads as `none` in a build without Codex image generation.
 */
export function imageProviderSelection(
  settings: MediaSettings,
  available: boolean = codexImageGenerationAvailable(),
): AiImageProviderSelection {
  const stored: unknown = settings?.media?.imageProvider
  if (stored === 'none') return 'none'
  if (stored === 'antigravity') return 'antigravity'
  const key = AI_MEDIA_PROVIDERS.find((m) => m.id === stored)
  if (key && providerHasCapability(key, 'image')) return key.id
  const selection = stored === 'codex' ? 'codex' : DEFAULT_AI_IMAGE_PROVIDER
  return selection === 'codex' && !available ? 'none' : selection
}

/**
 * The backend for a request that is about to start:
 *
 * 1. the selected backend, when it can run;
 * 2. otherwise a subscription that can: Codex, then Antigravity;
 * 3. otherwise any configured key provider; several are tried in catalog order.
 *
 * A subscription generates only on a `ready` plan, never on a `metered` login
 * (accepted or not): paying per image is what the key providers are for.
 * `none` selected means no preference, which starts at step 2.
 */
export function resolveImageBackend(
  settings: MediaSettings,
  context: AiImageBackendContext = {},
): AiImageBackend {
  const usable = {
    codex:
      (context.codexImageAvailable ?? codexImageGenerationAvailable()) &&
      context.codex?.state === 'ready',
    antigravity:
      context.antigravityImageAvailable === true && context.antigravity?.state === 'ready',
  }
  const selection = imageProviderSelection(settings, true)
  if (selection === 'codex' || selection === 'antigravity') {
    if (usable[selection]) return { kind: selection }
  } else if (selection !== 'none') {
    const selected = usableKeyConfig(settings, selection)
    if (selected) return { kind: 'key', ...selected }
  }
  if (usable.codex) return { kind: 'codex' }
  if (usable.antigravity) return { kind: 'antigravity' }
  const first = configuredImageKeyProviders(settings)[0]
  const fallback = first ? usableKeyConfig(settings, first) : null
  return fallback ? { kind: 'key', ...fallback } : { kind: 'none' }
}
