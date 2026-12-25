/** What the AI panel asks of the main process. `ai:*` and `app:*` are shared by all editors and answered once. */
import type { AiStreamChunk } from '@genoffice/ai-provider'
import type { AiPanelPrefs } from '@genoffice/ui'

export const AI_CHANNELS = {
  getSettings: 'ai:get-settings',
  setSettings: 'ai:set-settings',
  settingsChanged: 'ai:settings-changed',
  openModelSettings: 'ai:open-model-settings',
  stream: 'ai:stream',
  streamChunk: 'ai:stream-chunk',
  streamCancel: 'ai:stream-cancel',
  toolCancel: 'ai:tool-cancel',
  webSearch: 'ai:web-search',
  readUrl: 'ai:read-url',
  getPanelPrefs: 'app:get-ai-panel-prefs',
  setPanelPrefs: 'app:set-ai-panel-prefs',
  panelPrefsChanged: 'app:ai-panel-prefs-changed',
  addAttachments: 'image:ai-add-attachments',
  addAttachmentPaths: 'image:ai-add-attachment-paths',
  readAttachment: 'image:ai-read-attachment',
  readAttachmentImage: 'image:ai-read-attachment-image',
  addPastedImage: 'image:ai-add-pasted-image',
  generateImage: 'image:ai-generate-image',
} as const

/** attachments the model gets as pictures; all others are read as text */
export const ATTACHMENT_IMAGE_EXTS: ReadonlySet<string> = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
])

export interface AttachmentMeta {
  path: string
  name: string
  /** lowercase, without the dot */
  ext: string
  sizeBytes: number
}

export interface AttachmentAddResult {
  accepted: AttachmentMeta[]
  /** one line for each file that was turned down, in the user's language */
  rejected: string[]
}

export interface AttachmentReadResult {
  ok: boolean
  error?: string
  name?: string
  totalChars?: number
  offset?: number
  text?: string
}

export interface AttachmentImageResult {
  ok: boolean
  base64?: string
  mime?: string
  error?: string
}

export interface GenerateImageRequest {
  prompt: string
  aspectRatio: string
  transparent: boolean
  /** the part of the open picture to work from, as a data URL */
  reference: string
}

export type GenerateImageResult =
  { ok: true; bytes: Uint8Array; note?: string } | { ok: false; error: string }

export interface WebSearchResult {
  answer?: string
  results: Array<{ title: string; url: string; snippet: string }>
  method: string
  /** failure reason when method === 'error' */
  error?: string
}

export type ReadUrlResult =
  | {
      ok: true
      /** the final address after redirects */
      url: string
      title?: string
      text: string
      /** where this slice of the text starts */
      offset: number
      totalChars: number
      truncated: boolean
      /** where the next slice starts; only when truncated */
      nextOffset?: number
    }
  | { ok: false; error: string; errorCode: string }

export type AttachmentChannels = Pick<
  typeof AI_CHANNELS,
  | 'addAttachments'
  | 'addAttachmentPaths'
  | 'readAttachment'
  | 'readAttachmentImage'
  | 'addPastedImage'
>

export interface ImageAiApi {
  getSettings(): Promise<unknown>
  setSettings(settings: unknown): Promise<void>
  onSettingsChanged(handler: () => void): () => void
  getPanelPrefs(): Promise<AiPanelPrefs>
  setPanelPrefs(patch: Partial<AiPanelPrefs>): Promise<void>
  onPanelPrefsChanged(handler: (prefs: AiPanelPrefs) => void): () => void
  aiStream(request: unknown): Promise<void>
  aiStreamCancel(requestId: string): Promise<void>
  onAiStream(handler: (chunk: AiStreamChunk) => void): () => void
  openModelSettings(): Promise<void>
  /** null when the user closed the dialog */
  addAttachments(): Promise<AttachmentAddResult | null>
  addAttachmentPaths(paths: string[]): Promise<AttachmentAddResult>
  readAttachment(path: string, offset: number, maxChars: number): Promise<AttachmentReadResult>
  readAttachmentImage(path: string): Promise<AttachmentImageResult>
  addPastedImage(bytes: Uint8Array, ext: string): Promise<AttachmentAddResult>
  webSearch(query: string, maxResults?: number, callId?: string): Promise<WebSearchResult>
  readUrl(url: string, offset?: number, callId?: string): Promise<ReadUrlResult>
  cancelToolCall(callId: string): Promise<void>
  generateImage(request: GenerateImageRequest): Promise<GenerateImageResult>
  resolveFilePath(file: File): string
}
