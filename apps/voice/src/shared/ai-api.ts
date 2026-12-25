/**
 * What the AI panel asks of the main process. `ai:*` and `app:*` are answered once
 * for all editors; attachments are read as in the image editor.
 */
import { AI_CHANNELS as IMAGE_AI_CHANNELS, type ImageAiApi } from '../../../image/src/shared/ai-api'
import type { ImageSubscriptionApi } from '../../../image/src/shared/subscription-api'

export { ATTACHMENT_IMAGE_EXTS, type AttachmentMeta } from '../../../image/src/shared/ai-api'

export const ATTACHMENT_CHANNELS = {
  addAttachments: 'voice:ai-add-attachments',
  addAttachmentPaths: 'voice:ai-add-attachment-paths',
  readAttachment: 'voice:ai-read-attachment',
  readAttachmentImage: 'voice:ai-read-attachment-image',
  addPastedImage: 'voice:ai-add-pasted-image',
} as const

export const AI_CHANNELS = { ...IMAGE_AI_CHANNELS, ...ATTACHMENT_CHANNELS }

export type VoiceAiApi = Omit<ImageAiApi, 'generateImage'>
export type VoiceSubscriptionApi = ImageSubscriptionApi
