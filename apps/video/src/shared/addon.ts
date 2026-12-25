/** The video editor as something a person adds in Settings (decision 0254), as its screen sees it. */

export type VideoAddonFailure =
  /** not fetched: no connection, or not the file expected */
  | 'download'
  /** the file the person picked is not this version's pack */
  | 'file'
  /** not written: no room, or no access */
  | 'disk'
  /** a video is open, so it stays */
  | 'open'
  /** not all of it could be deleted */
  | 'remove'

export type VideoAddonState =
  /** this app offers none on this computer */
  | { kind: 'unavailable' }
  /** `outdated`: one of an earlier version is here, which this version cannot use */
  | { kind: 'none' | 'outdated'; megabytes: number; failed?: VideoAddonFailure }
  | { kind: 'getting' | 'unpacking'; done: number }
  | { kind: 'ready'; megabytes: number; failed?: VideoAddonFailure }
  | { kind: 'removing' }

export const VIDEO_ADDON_CHANNELS = {
  get: 'video-addon:get',
  add: 'video-addon:add',
  addFile: 'video-addon:add-file',
  cancel: 'video-addon:cancel',
  remove: 'video-addon:remove',
  changed: 'video-addon:changed',
} as const

export interface VideoAddonApi {
  get(): Promise<VideoAddonState>
  add(): Promise<VideoAddonState>
  /** asks for the pack's file first */
  addFile(): Promise<VideoAddonState>
  cancel(): Promise<void>
  remove(): Promise<VideoAddonState>
  onChange(handler: (state: VideoAddonState) => void): () => void
}
