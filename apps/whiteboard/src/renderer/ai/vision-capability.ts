/**
 * Whether the AI model that will answer can take a PNG image of the whiteboard
 * page alongside the `<whiteboard_page>` text table.
 */
import {
  getProviderAdapter,
  localModelCapabilities,
  modelLacksVision,
  selectAiProvider,
  type AiSettings,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'

export function modelSupportsVision(
  settings: AiSettings | null | undefined,
  statuses: AiSubscriptionStatuses,
): boolean {
  if (!settings) return false
  const { provider } = selectAiProvider(settings, statuses)
  if (!provider) return false
  // an endpoint of the user's own counts only when its profile says so: a wrong guess ends the run in an error
  if (provider === 'custom') return localModelCapabilities(settings).vision === true
  return (
    getProviderAdapter(provider).capabilities.vision &&
    !modelLacksVision(settings.providers?.[provider]?.model ?? '')
  )
}
