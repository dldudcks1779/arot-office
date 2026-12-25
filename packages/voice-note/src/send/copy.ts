import type { ByteSink, ByteSource } from '../file/bytes'
import type { OpenedNote } from '../file/read-note'
import { writeNote } from '../file/write-note'
import { newNoteId } from '../model/ids'
import type { Transcript, VoiceNote } from '../model/types'

export interface SendChoice {
  sound: boolean
  /** Marks and memos. */
  items: boolean
}

/**
 * Writes a copy of a note to give to someone else; the note itself does not
 * change. Entries and keys this version does not know may hold the very thing
 * that was left out, so they only go along when everything does.
 */
export function writeNoteToSend(options: {
  note: VoiceNote
  choice: SendChoice
  base?: OpenedNote | null
  sounds?: ReadonlyMap<string, ByteSource>
  sink: ByteSink
}): Promise<void> {
  const { note, choice, ...rest } = options
  return writeNote({
    ...rest,
    note: copyOf(note, choice),
    keepUnknown: choice.sound && choice.items,
  })
}

function copyOf(note: VoiceNote, choice: SendChoice): VoiceNote {
  const all = choice.sound && choice.items
  const { manifest, transcript, notes } = all ? note : onlyChosen(note, choice)
  // Another note with its own id, so that the sender's unfinished work is
  // never matched to the copy.
  return { manifest: { ...manifest, id: newNoteId() }, transcript, notes }
}

/** Built from nothing, key by key, so that nothing unknown comes along. */
function onlyChosen({ manifest, transcript, notes }: VoiceNote, choice: SendChoice): VoiceNote {
  const { format, version, id, createdAt, durationMs, language, models } = manifest
  return {
    manifest: {
      ...{ format, version, id, createdAt, durationMs, language },
      audio: choice.sound ? manifest.audio : [],
      soundRemoved: choice.sound ? manifest.soundRemoved : true,
      models,
    },
    transcript: onlyText(transcript, choice.sound),
    notes: {
      version: 1,
      items: choice.items
        ? notes.items.map(({ id, kind, atMs, text }) => ({ id, kind, atMs, text }))
        : [],
      gaps: notes.gaps.map(({ atMs, lengthMs, reason }) => ({ atMs, lengthMs, reason })),
    },
  }
}

/** Which voices sound alike says something about the sound, and goes only with it. */
function onlyText(transcript: Transcript, withSound: boolean): Transcript {
  const { version, state, nextMs, speakers, turns, lanes, alike, notAlike, alikeRuns } = transcript
  return {
    version,
    // Without the sound it cannot go on.
    state: !withSound && state === 'partial' ? 'stopped' : state,
    nextMs,
    speakers: speakers.map(({ id, name }) => ({ id, name })),
    turns: turns.map(({ id, speaker, startMs, endMs, text, words, edited, overlap }) => ({
      ...{ id, speaker, startMs, endMs, text, edited, overlap },
      words: words.map(({ text, startMs, endMs }) => ({ text, startMs, endMs })),
    })),
    lanes: lanes.map(({ speaker, startMs, endMs }) => ({ speaker, startMs, endMs })),
    ...(withSound && alike && { alike }),
    ...(withSound && notAlike && { notAlike }),
    ...(withSound && alikeRuns && { alikeRuns }),
  }
}
