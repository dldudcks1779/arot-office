/** The recordings that are in no note file yet, in the work folders of this computer. */
import { UnsavedRecordings as Shared } from '@genoffice/voice-note'
import { noteFiles, soundTool } from './on-disk'
import type { VoiceTool } from './voice-tool'
import type { WorkFolders } from './work-folders'

export class UnsavedRecordings extends Shared {
  /**
   * @param isLive that recording runs, and is none of these
   * @param isSearching one may run in a folder nobody knows
   */
  constructor(
    folders: WorkFolders,
    tool: VoiceTool,
    isLive: (session: string) => boolean,
    isSearching: () => boolean,
  ) {
    const parts = { folders, files: noteFiles(folders), tool: soundTool(folders, tool) }
    super({ ...parts, isLive, isSearching })
  }
}
