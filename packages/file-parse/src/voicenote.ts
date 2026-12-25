import { open } from 'node:fs/promises'
import { noteTextForAi, openNote, type ByteSource, type VoiceNote } from '@genoffice/voice-note'

/** The words a note itself does not hold, such as the name of a speaker nobody named. */
const LABELS: Parameters<typeof noteTextForAi>[1] = {
  speaker: (number) => `Speaker ${number}`,
  gap: (lengthMs, reason) =>
    reason === 'append'
      ? 'recorded later'
      : `${Math.max(1, Math.round(lengthMs / 60_000))} min not recorded`,
  mark: 'Mark',
  memo: 'Memo',
}

/**
 * A `.voicenote` without its sound, which may be hundreds of megabytes: only the
 * directory of the file and the text parts are read.
 */
export async function readVoiceNote(filePath: string): Promise<VoiceNote> {
  const file = await open(filePath, 'r')
  try {
    const source: ByteSource = {
      size: (await file.stat()).size,
      read: async (start, end) => {
        const bytes = new Uint8Array(end - start)
        let have = 0
        while (have < bytes.length) {
          const { bytesRead } = await file.read(bytes, have, bytes.length - have, start + have)
          if (bytesRead === 0) break
          have += bytesRead
        }
        return bytes.subarray(0, have)
      },
    }
    return (await openNote(source)).note
  } finally {
    await file.close()
  }
}

/**
 * What was said, who said it and when, with the marks and memos, for an AI and
 * for the search. Made by `noteTextForAi`, the one way text of a note goes out.
 */
export async function voiceNoteToText(filePath: string): Promise<string> {
  return noteTextForAi(await readVoiceNote(filePath), LABELS).text
}
