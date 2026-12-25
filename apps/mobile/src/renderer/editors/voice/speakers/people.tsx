/** The people of a note as the screens show them. */
import { speakerNames, type Transcript } from '@genoffice/voice-note'
import type { Lang } from '@genoffice/i18n'
import { noteLabels } from '../../../../../../voice/src/shared/labels'

/**
 * They stand in the order of their numbers, and their place is their colour. Colours
 * only help to tell them apart: the name always stands beside.
 */
export interface Person {
  readonly id: string
  readonly name: string
}

export const peopleOf = (transcript: Transcript, lang: Lang): Person[] =>
  [...speakerNames(transcript, noteLabels(lang))].map(([id, name]) => ({ id, name }))

/** 로 or 으로, by how a name ends when it is read; both where nobody can tell. */
export function into(name: string): string {
  const last = name.trim().at(-1) ?? ''
  const syllable = last.charCodeAt(0) - 0xac00
  if (syllable >= 0 && syllable < 11_172) return [0, 8].includes(syllable % 28) ? '로' : '으로'
  return /\d/.test(last) ? ('036'.includes(last) ? '으로' : '로') : '(으)로'
}

/** As many as the engine tells apart. */
const COLORS = 8
export const colorOf = (place: number): number => place % COLORS

export const Spot = ({ color }: { readonly color: number }) => (
  <span className="voice-spot" data-speaker={color} aria-hidden="true" />
)

export const Who = ({ color, name }: { readonly color: number; readonly name: string }) => (
  <>
    <Spot color={color} />
    <bdi>{name}</bdi>
  </>
)
