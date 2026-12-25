/** Work folders, note files, the sound tool and the speech engine of this computer, as an open note asks for them. */
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import {
  isSoundName,
  type Hearer,
  type NoteFiles,
  type OutsideSound,
  type SoundTool,
} from '@genoffice/voice-note'
import {
  DIARIZE_MODEL,
  SpeechError,
  TRANSCRIBE_MODEL,
  type Speech,
  type SpeechErrorCode,
} from '@genoffice/speech'
import {
  contentsOf,
  FileBytes,
  findSounds,
  holdsSound,
  readNoteFile,
  samePath,
  stampOf,
  writeNoteFile,
} from './note-file'
import { OpenSoundError } from './sound-files'
import { isHeld, type VoiceTool } from './voice-tool'
import type { WorkFolders } from './work-folders'

export type SpeechForNotes = Pick<Speech, 'available' | 'hearNote'> & {
  models: Pick<Speech['models'], 'missing'>
}

const isFile = (sound: OutsideSound): FileBytes => {
  if (sound instanceof FileBytes) return sound
  throw new TypeError('a sound that is not in a file')
}
export const areFiles = (sounds: ReadonlyMap<string, OutsideSound>): Map<string, FileBytes> =>
  new Map([...sounds].map(([name, sound]) => [name, isFile(sound)]))

export const noteFiles = (folders: WorkFolders): NoteFiles => ({
  exists: existsSync,
  isSame: samePath,
  nameOf: (path) => basename(path),
  stampOf,
  read: readNoteFile,
  write: (order) => writeNoteFile({ ...order, sounds: areFiles(order.sounds) }),
  contentsOf,
  // A note made elsewhere names its sound: never anything outside the folder.
  sound: (folder, file) =>
    isSoundName(file)
      ? FileBytes.of(folders.file(folder, ...file.split('/')))
      : Promise.reject(new Error('not a sound of the note')),
  holdsSound: (opened, sounds) => holdsSound(opened, areFiles(sounds)),
  findSounds: (opened, sounds) => findSounds(opened, sounds.map(isFile)),
})

export const soundTool = (folders: WorkFolders, tool: VoiceTool): SoundTool => ({
  recover: (folder, heldForMs) => tool.recover(folders.dir(folder), heldForMs),
  measure: (sounds) => tool.measure(sounds),
  isHeld,
})

export const hearer = (speech: SpeechForNotes, tool: VoiceTool): Hearer<SpeechErrorCode> => ({
  async cannot() {
    if (!speech.available()) return 'no-engine'
    const missing = await speech.models.missing([DIARIZE_MODEL, TRANSCRIBE_MODEL])
    return missing.length > 0 ? 'no-models' : null
  },
  hear: ({ folder, file, ...note }, told) =>
    // A recording may have been heard while it went on (`ahead.ts`); its name is that of its folder.
    speech.hearNote(
      { ...note, tool: tool.program, ...(file === 'heard.json' && { recording: folder }) },
      told,
    ),
  whatFailed(error) {
    // Somebody who deletes the models ends everything that uses them.
    if (error instanceof DOMException && error.name === 'AbortError') return { kind: 'no-models' }
    const isFull = error instanceof OpenSoundError && error.why === 'disk'
    const code = error instanceof SpeechError ? error.code : isFull ? 'no-space' : 'storage'
    return code === 'no-model' ? { kind: 'no-models' } : { kind: 'failed', code }
  },
})
