/**
 * How the shell's pages (home, settings, the manual) learn that this run does
 * not offer voice notes, in the same way as image-editor-query.ts.
 */
export const VOICE_NOTES_OFF_QUERY = { voice: 'off' } as const

export function voiceNotesOffered(search: string = globalThis.location?.search ?? ''): boolean {
  return new URLSearchParams(search).get('voice') !== VOICE_NOTES_OFF_QUERY.voice
}
