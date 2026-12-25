/** How much each person said. */
import type { Transcript } from '@genoffice/voice-note'

export interface SpokenTime {
  ms: number
  /** 0 to 1, of all that was said */
  share: number
}

export function spokenTimes({
  speakers,
  turns,
  lanes,
}: Pick<Transcript, 'speakers' | 'turns' | 'lanes'>): Map<string, SpokenTime> {
  const spoken = new Map(speakers.map(({ id }) => [id, 0]))
  // Without lanes, as in a note from elsewhere, the text tells.
  for (const { speaker, startMs, endMs } of lanes.length > 0 ? lanes : turns) {
    spoken.set(speaker, (spoken.get(speaker) ?? 0) + Math.max(0, endMs - startMs))
  }
  const all = [...spoken.values()].reduce((sum, ms) => sum + ms, 0)
  return new Map([...spoken].map(([id, ms]) => [id, { ms, share: all > 0 ? ms / all : 0 }]))
}
