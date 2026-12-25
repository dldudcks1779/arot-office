export * from './model/types'
export { isSoundName } from './model/parse'
export { VoiceNoteError, type VoiceNoteErrorCode } from './model/errors'
export { newId, newNoteId } from './model/ids'
export { createNote, withSoundLengths, type NewSegment } from './model/create'

export { bytesSource, type ByteSink, type ByteSource } from './file/bytes'
export { copySound, openNote, type OpenedNote, type PartIssue } from './file/read-note'
export { writeNote, type WriteNoteOptions } from './file/write-note'

export * from './ops/speakers'
export { alikeGroups, clearestMoment, dismissAlike, joinAlike } from './ops/alike'
export * from './ops/turns'
export * from './ops/items'
export { appendSound, cutAfter, nextSoundFile, removeSound } from './ops/sound'
export { carryWords, isUnspaced, wordPlaces } from './ops/words'
export { NoteHistory } from './ops/history'

export {
  addRecord,
  heardLine,
  heardStart,
  parseHeard,
  type Heard,
  type HeardAlike,
  type HeardRecord,
  type HeardStart,
  type HeardText,
  type HeardVoices,
  type Stretch,
} from './merge/heard'
export { absorbHeard, hasTextOf, resultOf, withHeard, withRedo } from './merge/absorb'

export { writeNoteToSend, type SendChoice } from './send/copy'

export {
  formatNoteTime,
  speakerNames,
  timelineOf,
  type ExportChoice,
  type ExportLabels,
  type TimelineEntry,
} from './export/timeline'
export { noteToMarkdown, noteToPlainText, noteToTextFile } from './export/documents'
export {
  itemsTable,
  noteToCsv,
  spokenTable,
  type Cell,
  type Table,
  type TableLabels,
} from './export/table'
export { noteToXlsx } from './export/xlsx'
export { noteToSrt } from './export/subtitles'
export {
  checkTurnEdits,
  noteTextForAi,
  type AiText,
  type AiTextRange,
  type TurnEdit,
  type TurnEditRefusal,
} from './export/for-ai'

export * from './doc'
