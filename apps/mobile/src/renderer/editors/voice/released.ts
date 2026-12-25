declare const __IEUM_VOICE_NOTES__: boolean

/** Whether this build has voice notes (`config/tracks/voice.ts`). Without them nothing shows any. */
export const hasVoiceNotes: boolean =
  typeof __IEUM_VOICE_NOTES__ === 'boolean' && __IEUM_VOICE_NOTES__
