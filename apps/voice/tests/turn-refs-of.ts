import { noteTextForAi, type VoiceNote } from '@genoffice/voice-note'
import { noteLabels } from '../src/shared/labels'

/** The names an AI knows the turns by, in their order. */
export const turnRefsOf = (note: VoiceNote): string[] =>
  [...noteTextForAi(note, noteLabels('en')).text.matchAll(/^\[(\w+)\]/gm)].map(([, ref]) => ref!)
