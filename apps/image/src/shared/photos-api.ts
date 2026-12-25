/** Working on many photo files at once. The page knows them by id and name, never by path. */
import type { SaveFormat } from '@genoffice/image-engine'

export interface PhotoFile {
  id: string
  name: string
}

export interface PhotoBytes {
  bytes: Uint8Array
  /** changes with the file: what was found in one version says nothing about another */
  version: string
}

export interface PhotoWrite {
  id: string
  /** the version the result was made from */
  version: string
  format: SaveFormat
  /** null: the file as it is */
  bytes: Uint8Array | null
}

/** Names the folder the results go into. */
export type SavedKind = 'covered' | 'converted'

export interface ImagePhotosApi {
  /** the file of the tab, unless it has unsaved changes */
  current(): Promise<PhotoFile | null>
  pick(from: 'files' | 'folder'): Promise<PhotoFile[]>
  /** null when it cannot be read */
  read(id: string): Promise<PhotoBytes | null>
  /** asks where, and makes a new folder there; false when the user backed out */
  startSaving(kind: SavedKind): Promise<boolean>
  write(photo: PhotoWrite): Promise<boolean>
  openSaved(): void
}
