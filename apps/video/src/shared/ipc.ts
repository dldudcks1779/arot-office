/** The contract between the video editor's page, its preload and the main process. */
import type { AiPanelPrefs } from '@genoffice/ui'
import type { AiSettings, AiStreamChunk, AiStreamRequest } from '@genoffice/ai-provider'
import type { Lang } from '@genoffice/i18n'
import type { VideoSubscriptionApi } from './subscription-api'

export const VIDEO_CHANNELS = {
  start: 'video:start',
  projectChanged: 'video:project-changed',
  read: 'video:read',
  apply: 'video:apply',
  undo: 'video:undo',
  redo: 'video:redo',
  musicStep: 'video:music-step',
  background: 'video:background',
  exportRequest: 'video:export-request',
  exportRun: 'video:export-run',
  exportProgress: 'video:export-progress',
  exportStop: 'video:export-stop',
  exportShow: 'video:export-show',
  captionSpeech: 'video:caption-speech',
  captionSpeechStop: 'video:caption-speech-stop',
  dipMusic: 'video:dip-music',
  speechState: 'video:speech-state',
  speechAnswer: 'video:speech-answer',
  speechStop: 'video:speech-stop',
  filesPick: 'video:files-pick',
  filesAdd: 'video:files-add',
  filesAddPastedImage: 'video:files-add-pasted-image',
  filesRead: 'video:files-read',
  filesReadImage: 'video:files-read-image',
} as const

export const APP_CHANNELS = {
  getLanguage: 'app:get-language',
  languageChanged: 'app:language-changed',
  getTheme: 'app:get-theme',
  themeChanged: 'app:theme-changed',
  getAiPanelPrefs: 'app:get-ai-panel-prefs',
  setAiPanelPrefs: 'app:set-ai-panel-prefs',
  aiPanelPrefsChanged: 'app:ai-panel-prefs-changed',
  openSourcePath: 'home:open-path',
} as const

/** The shared AI channels, registered once for the whole app by the docs main. Called, never registered. */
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
} as const

export type UiTheme = 'light' | 'dark' | 'system'

/** A video project: a folder with the film, its captions and its media. */
export interface VideoProject {
  id: string
  name: string
  path: string
}

export interface VideoStart {
  /** the editor's address for the frame; it signs the frame in to the local server */
  url: string
  project: VideoProject
}

export interface VideoApplyResult {
  ok: boolean
  /** each op tried, in order; the last one is the refused one when `ok` is false */
  results: { op: string; ok: boolean; text: string }[]
  changed?: boolean
  /** takes this change back while nothing else changed the video after it */
  token?: string
  /** the film as the change left it, as JSON: the editing page is told it is the app's own */
  film?: string
}

export interface VideoUndoResult {
  undone: boolean
  /** as in `VideoApplyResult` */
  film?: string
}

export interface VideoRedoResult {
  redone: boolean
  /** as in `VideoApplyResult` */
  film?: string
}

/** A step of the app's own (music dipped once speech was heard), for the page's history. */
export interface VideoMusicStep {
  token: string
  /** as in `VideoApplyResult` */
  film: string
  /** the project it is in, by the editor's id */
  project: string
}

/** Captions made from what is said in the video, and how to take them back. */
export interface VideoSpeechResult {
  ok: boolean
  /** what came of it, for the AI */
  text: string
  /** how many caption lines there are now */
  lines?: number
  changed?: boolean
  token?: string
  /** as in `VideoApplyResult` */
  film?: string
}

/**
 * The app's music dipped while people speak, asked by the AI as the menu asks it (music-fit.mjs `dipNow`): what came
 * of it, and the dip's step when one was made.
 */
export interface VideoDipResult {
  kind: 'dipped' | 'unchanged' | 'noMusic' | 'none' | 'declined' | 'off' | 'failed' | 'stopped'
  reason?: string
  token?: string
  /** as in `VideoApplyResult` */
  film?: string
}

/** Captions from speech, as the tab shows it. */
export type VideoSpeechState =
  | { kind: 'idle' }
  /** may the model that hears be fetched? */
  | { kind: 'ask'; megabytes: number }
  | { kind: 'getting'; done: number }
  | { kind: 'hearing'; done: number }
  /** something to say once, about music that could not be dipped */
  | { kind: 'note'; text: string }

/** How an export ended: the file's name, or that the person gave no place for it or stopped it. */
export type VideoExportOutcome = { saved: string } | { cancelled: true }

export interface VideoCoreApi {
  /** starts the editor for this tab's project; again after a failure */
  start(): Promise<VideoStart>
  /** the person opened another project inside the editor */
  onProjectChanged(handler: (project: VideoProject) => void): () => void
  readVideo(): Promise<string>
  applyVideoOps(ops: unknown[]): Promise<VideoApplyResult>
  undoVideoStep(token: string): Promise<VideoUndoResult>
  /** makes a step of the app's own again after its undo */
  redoVideoStep(token: string): Promise<VideoRedoResult>
  /** the app dipped music as a step of its own */
  onMusicStep(handler: (step: VideoMusicStep) => void): () => void
  /** the color of the plain background in a clip's picture, as #rrggbb; null when it has none */
  backgroundOf(clip: string): Promise<string | null>
  /** writes down what is said and puts it on the film as captions; `replace` those there already */
  captionSpeech(replace: boolean): Promise<VideoSpeechResult>
  stopCaptionSpeech(): void
  /** dips the app's music while people speak: the songs of these clips, else every song that still dips */
  dipMusic(clips: string[]): Promise<VideoDipResult>
  onSpeechState(handler: (state: VideoSpeechState) => void): () => void
  /** may the model be fetched? */
  answerSpeech(yes: boolean): void
  /** stops fetching or hearing */
  stopSpeech(): void
  /** asks where to save, then exports; rejects with the reason when it fails */
  exportVideo(): Promise<VideoExportOutcome>
  stopExport(): void
  /** shows the last exported file in its folder */
  showExported(): void
  onExportProgress(handler: (done: number) => void): () => void
  /** Export was picked in the app's menu */
  onExportRequest(handler: () => void): () => void
  getLanguage(): Promise<Lang>
  onLanguageChanged(handler: (lang: Lang) => void): () => void
  getTheme(): Promise<UiTheme>
  onThemeChanged(handler: (theme: UiTheme) => void): () => void
}

export const ATTACHMENT_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

export interface AttachmentMeta {
  path: string
  name: string
  ext: string
  sizeBytes: number
}

export interface AttachmentAddResult {
  accepted: AttachmentMeta[]
  /** per-file reasons, already localized */
  rejected: string[]
}

export interface AttachmentReadResult {
  ok: boolean
  name?: string
  totalChars?: number
  offset?: number
  text?: string
  error?: string
}

export interface AttachmentImageResult {
  ok: boolean
  base64?: string
  mime?: string
  error?: string
}

export interface WebSearchResult {
  answer?: string
  results: Array<{ title: string; url: string; snippet: string }>
  method: string
  /** failure reason when method === 'error' */
  error?: string
}

/** One page of a web page read for the AI (the shared ai:read-url handler) */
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

export interface VideoAiApi {
  pickAttachments(): Promise<AttachmentAddResult | null>
  addAttachmentPaths(paths: string[]): Promise<AttachmentAddResult>
  addPastedImage(data: ArrayBuffer, ext: string): Promise<AttachmentAddResult>
  readAttachment(path: string, offset: number, maxChars: number): Promise<AttachmentReadResult>
  readAttachmentImage(path: string): Promise<AttachmentImageResult>
  /** local path of a dropped / pasted File, '' when it has none */
  getPathForFile(file: File): string
  /** open any shell-routed document path (a citation in an AI answer) */
  openSourcePath(path: string): Promise<void>
  getAiPanelPrefs(): Promise<AiPanelPrefs>
  setAiPanelPrefs(patch: Partial<AiPanelPrefs>): Promise<AiPanelPrefs>
  onAiPanelPrefsChanged(handler: (prefs: AiPanelPrefs) => void): () => void
  getAiSettings(): Promise<AiSettings>
  setAiSettings(settings: AiSettings): Promise<void>
  onAiSettingsChanged(handler: () => void): () => void
  /** shell only: switch to Home and open Settings › AI Model (rejects in standalone) */
  openAiModelSettings(): Promise<void>
  subscription: VideoSubscriptionApi
  aiStream(request: AiStreamRequest): Promise<void>
  aiStreamCancel(requestId: string): Promise<void>
  onAiStream(handler: (chunk: AiStreamChunk) => void): () => void
  webSearch(query: string, maxResults?: number, callId?: string): Promise<WebSearchResult>
  /** Read one web page as text (the shared ai:read-url handler), paged by character offset */
  readUrl(url: string, offset?: number, callId?: string): Promise<ReadUrlResult>
  /** Cancel a single in-flight read_url / web_search call without aborting the AI stream */
  cancelToolCall?(callId: string): Promise<void>
}

export type VideoApi = VideoCoreApi & VideoAiApi
