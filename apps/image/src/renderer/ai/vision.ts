import {
  getProviderAdapter,
  localModelCapabilities,
  modelLacksVision,
  selectAiProvider,
  type AiSettings,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'

/**
 * Whether the model that will answer takes pictures. Sending one to a model that does not ends the
 * run in an error, so a local model counts only when its profile says so.
 */
export function modelSeesPictures(settings: AiSettings, statuses: AiSubscriptionStatuses): boolean {
  const { provider } = selectAiProvider(settings, statuses)
  if (!provider) return false
  if (provider === 'custom') return localModelCapabilities(settings).vision === true
  return (
    getProviderAdapter(provider).capabilities.vision &&
    !modelLacksVision(settings.providers?.[provider]?.model ?? '')
  )
}
