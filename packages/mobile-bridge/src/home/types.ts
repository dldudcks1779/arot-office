import type { MobileDocFormat } from '../transport'

/** Points at one file the home screen shows, whichever list it came from. */
export type FileRef =
  | { readonly kind: 'recent'; readonly id: string }
  | { readonly kind: 'favorite'; readonly docKey: string }
  | { readonly kind: 'folder'; readonly folderId: string; readonly entryId: string }
  | { readonly kind: 'incoming'; readonly batchId: string; readonly entryId: string }

export interface LinkedFolder {
  readonly id: string
  readonly name: string
  readonly status: 'ok' | 'lost'
  readonly lostReason?: string
  readonly addedAt: number
}

/**
 * Whole-device document access (Android "All files access", decision 0218).
 * `supported` is false on iOS and on Android before 11, where the app keeps to picked files
 * and linked folders.
 */
export interface DeviceDocsAccess {
  readonly supported: boolean
  readonly granted: boolean
}

/**
 * One document on the device's shared storage (decision 0218). `id` is valid until the next
 * `listDeviceDocs`; the document's location never leaves the native side.
 */
export interface DeviceDoc {
  readonly id: string
  readonly name: string
  readonly format: MobileDocFormat
  readonly sizeBytes?: number
  /** Last modification time (ms). */
  readonly modifiedAt?: number
  /** Folder below the storage root (`Download`, `Documents/Work`). */
  readonly location?: string
}

/** `id` is a key that is only valid inside the listing it came from. */
export interface FolderEntry {
  readonly id: string
  readonly name: string
  readonly isDir: boolean
  readonly format?: MobileDocFormat
  readonly isPicture: boolean
  readonly sizeBytes?: number
  readonly modifiedAt?: number
  /** The file is starred (absent from older backends: not starred). */
  readonly favorite?: boolean
  /** The starred file's group. */
  readonly groupId?: string | null
}

export interface FavoriteEntry {
  readonly docKey: string
  readonly name: string
  readonly format: MobileDocFormat
  readonly groupId: string | null
  readonly folderId?: string
  readonly addedAt: number
}

export interface FavoriteGroup {
  readonly id: string
  readonly name: string
}

export interface IncomingEntry {
  readonly id: string
  readonly name: string
  readonly mime: string
  readonly format?: MobileDocFormat
  readonly isPicture: boolean
  readonly sizeBytes?: number
}

export interface IncomingBatch {
  readonly id: string
  readonly entries: IncomingEntry[]
}

export interface UnlinkFolderResult {
  readonly removedEntries: number
}

export interface CountFolderEntriesResult {
  readonly count: number
}

export interface DeleteFilesFailure {
  readonly fileRef: FileRef
  readonly messageKey: string
}

export interface DeleteFilesResult {
  readonly deleted: FileRef[]
  readonly failed: DeleteFilesFailure[]
}

/** Raw answer of `mobile_home_read_bytes`. */
export interface FileRefBytesPayload {
  readonly bytesBase64: string
  readonly name: string
  readonly mime: string
}

export interface FileRefBytes {
  readonly bytes: Uint8Array
  readonly name: string
  readonly mime: string
}

/** Location hint for one recent row; `id` matches `RecentDocEntry.id`. */
export interface RecentMetaEntry {
  readonly id: string
  readonly folderId?: string
  readonly folderName?: string
  /** A kept copy of a document another app handed over (no rename, star, or delete). */
  readonly received?: boolean
}

export interface StorageUsage {
  readonly recoveryBytes: number
  readonly tempBytes: number
  readonly backupBytes: number
  /** Kept copies of received documents; missing from older backends. */
  readonly receivedBytes?: number
}

/** `received` removes the kept copies of received documents and their recent rows. */
export type ClearStorageKind = 'temp' | 'recovery' | 'received'

export interface ClearStorageResult {
  readonly freedBytes: number
}

export type AppPlatform = 'android' | 'ios' | 'other'

export interface AppInfo {
  readonly version: string
  readonly platform: AppPlatform
  readonly osVersion: string
}

export interface HomeOkResult {
  readonly ok: boolean
}

/** Lightweight thumbnail returned for home/folder/incoming file rows. */
export type ThumbnailPayload =
  | { readonly kind: 'image'; readonly mime: string; readonly dataBase64: string }
  | { readonly kind: 'text'; readonly title?: string; readonly snippet: string }
  | { readonly kind: 'none' }

/** Message keys the home commands reject with (`MobileCommandError.messageKey`). */
export const HOME_ERROR_KEYS = {
  nameInvalid: 'mobile.home.nameInvalid',
  nameTaken: 'mobile.home.nameTaken',
  notSupportedHere: 'mobile.home.notSupportedHere',
  groupNameInvalid: 'mobile.home.groupNameInvalid',
  groupNameTaken: 'mobile.home.groupNameTaken',
  folderLost: 'mobile.home.folderLost',
  urlRefused: 'mobile.home.urlRefused',
} as const

export type HomeErrorKey = (typeof HOME_ERROR_KEYS)[keyof typeof HOME_ERROR_KEYS]
