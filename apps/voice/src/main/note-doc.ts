/** An open note (`packages/voice-note/src/doc`) with its files on this computer. */
import { NoteDoc as SharedNoteDoc, type NoteHost, type NoteKey } from '@genoffice/voice-note'
import type { SpeechErrorCode } from '@genoffice/speech'
import { hearer, noteFiles, soundTool, type SpeechForNotes } from './on-disk'
import type { VoiceTool } from './voice-tool'
import type { WorkFolders } from './work-folders'

type Shared = NoteHost<SpeechErrorCode>

export interface DocHost extends Pick<Shared, 'isLive' | 'soundForEngine'> {
  folders: WorkFolders
  tool: VoiceTool
  speech: SpeechForNotes
}

export class NoteDoc extends SharedNoteDoc<SpeechErrorCode> {
  static open(host: DocHost, key: NoteKey): Promise<NoteDoc> {
    const { folders, tool, speech } = host
    return new NoteDoc({
      folders,
      files: noteFiles(folders),
      tool: soundTool(folders, tool),
      hearer: hearer(speech, tool),
      isLive: (folder) => host.isLive(folder),
      soundForEngine: (sound, folder, signal) => host.soundForEngine(sound, folder, signal),
      soundIsHeard: (folder) => folders.forgetDecoded(folder),
    }).load(key)
  }
}
