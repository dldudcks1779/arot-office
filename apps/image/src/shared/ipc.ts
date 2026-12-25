/** Channels and shapes between the image editor's main process part and its page. All names start with `image:`. */
import type { SaveFormat } from '@genoffice/image-engine'
import type { Lang } from '@genoffice/i18n'
import type { ImageAiApi } from './ai-api'
import type { ImagePhotosApi } from './photos-api'
import type { ImagePrintApi } from './print-api'
import type { ImageSubscriptionApi } from './subscription-api'

export const IMAGE_CHANNELS = {
  load: 'image:load',
  step: 'image:step',
  neighbors: 'image:neighbors',
  saveTarget: 'image:save-target',
  save: 'image:save',
  dirtyChanged: 'image:dirty-changed',
  saveRequest: 'image:save-request',
  saveRequestAck: 'image:save-request-ack',
  fileRenamed: 'image:file-renamed',
  menuCommand: 'image:menu-command',
  copyImage: 'image:copy-image',
  openClipboard: 'image:open-clipboard',
  openNew: 'image:open-new',
  print: 'image:print',
  confirmFlatten: 'image:confirm-flatten',
  showInFolder: 'image:show-in-folder',
  recoveryCopy: 'image:recovery-copy',
  recoveryCopyNow: 'image:recovery-copy-now',
  recoveryCopyNowDone: 'image:recovery-copy-now-done',
  photosCurrent: 'image:photos-current',
  photosPick: 'image:photos-pick',
  photosRead: 'image:photos-read',
  photosStartSaving: 'image:photos-start-saving',
  photosWrite: 'image:photos-write',
  photosOpenSaved: 'image:photos-open-saved',
} as const

export const APP_CHANNELS = {
  getLanguage: 'app:get-language',
  languageChanged: 'app:language-changed',
  getTheme: 'app:get-theme',
  themeChanged: 'app:theme-changed',
} as const

export type UiTheme = 'light' | 'dark' | 'system'
export type SaveMode = 'save' | 'save-as'
export type ImageMenuCommand =
  'undo' | 'redo' | 'copy' | 'print' | 'zoom-in' | 'zoom-out' | 'zoom-fit'

export interface OpenedImage {
  /** null for a copy brought back after a crash whose file is gone */
  filePath: string | null
  bytes: Uint8Array
  sizeBytes: number
  /** the bytes are a copy kept before a crash, not what is on disk */
  restored: boolean
  /** it came from the clipboard or was put together, and has never been a file */
  pasted?: boolean
}

export type LoadResult = { ok: true; image: OpenedImage } | { ok: false; error: string }

/** Where the file stands among the pictures of its folder. */
export interface Neighbors {
  index: number
  total: number
}

export interface SaveTargetRequest {
  mode: SaveMode
  /** the format to write; without it the file keeps its own */
  format?: SaveFormat
  /** the file must not be written over: only its first frame is being edited */
  keepOriginal: boolean
}

export type SaveTargetResult =
  | { ok: true; token: string; filePath: string; format: SaveFormat }
  | { ok: false; canceled: true }
  | { ok: false; canceled?: false; error: string }

export type SaveResult =
  | { ok: true; filePath: string; sizeBytes: number }
  | { ok: false; canceled: true }
  | { ok: false; canceled?: false; error: string }

export interface ImageApi {
  load(): Promise<LoadResult>
  /** the previous (-1) or next (1) picture of the folder; null when the user stayed */
  step(by: -1 | 1): Promise<LoadResult | null>
  neighbors(): Promise<Neighbors | null>
  saveTarget(request: SaveTargetRequest): Promise<SaveTargetResult>
  save(token: string, bytes: Uint8Array): Promise<SaveResult>
  setDirty(dirty: boolean): void
  onSaveRequest(handler: (mode: SaveMode) => void): () => void
  sendSaveRequestAck(ok: boolean): void
  onFileRenamed(handler: (path: string) => void): () => void
  onMenuCommand(handler: (command: ImageMenuCommand) => void): () => void
  copyImage(png: Uint8Array): Promise<boolean>
  /** The picture on the clipboard in a tab of its own; false when there is none. */
  openClipboard(): Promise<boolean>
  /** A picture made here, in a tab of its own and without a file. */
  openNew(png: Uint8Array): Promise<void>
  /** JPEG has no transparency: asks before see-through parts turn white */
  confirmFlatten(): Promise<boolean>
  showInFolder(): void
  writeRecoveryCopy(png: Uint8Array): Promise<void>
  onRecoveryCopyNow(handler: () => void): () => void
  sendRecoveryCopyNowDone(): void
  getLanguage(): Promise<Lang>
  onLanguageChanged(handler: (lang: Lang) => void): () => void
  getTheme(): Promise<UiTheme>
  onThemeChanged(handler: (theme: UiTheme) => void): () => void
  print: ImagePrintApi
  photos: ImagePhotosApi
  ai: ImageAiApi
  subscription: ImageSubscriptionApi
}
