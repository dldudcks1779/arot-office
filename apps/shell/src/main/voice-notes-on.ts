/**
 * Whether this run offers voice notes. Development runs have them; an installed
 * app does not until `apps/voice/release.json` says that they are released. The
 * packaging config reads the same switch, so nothing of them ships before.
 *
 * Pure, like image-editor-on.ts: `index.ts` sets the answer once at startup,
 * before any list that depends on it is built. Unset (tests), they are on.
 */
import type { HomeKindsSettings } from '../shared/home-kinds'

let on = true

export function setVoiceNotesOn(value: boolean): void {
  on = value
}

export function voiceNotesOn(): boolean {
  return on
}

/** The kinds of document Home, its settings and the menus offer to make. */
export function offeredHomeKinds(kinds: HomeKindsSettings): HomeKindsSettings {
  return on ? kinds : { ...kinds, order: kinds.order.filter((kind) => kind !== 'voice') }
}

export const isVoiceNote = (path: string): boolean => /\.voicenote$/i.test(path)
