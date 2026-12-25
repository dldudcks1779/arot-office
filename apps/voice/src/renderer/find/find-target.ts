/** Finding and replacing in the text of a note, for the panel that all editors share. */
import { findInText, type FindTarget } from '@genoffice/ui'
import { replaceTurnText, replaceTurnTexts } from '@genoffice/voice-note'
import { textOfTurn } from '../editor/TurnText'
import type { OpenNote } from '../note/open-note'

interface Match {
  turn: string
  start: number
  end: number
}

const ALL = 'vn-found'
const ACTIVE = 'vn-found-now'
/** More marks than this slow the page down and tell nobody anything. */
const MARKED = 2_000

export function replaceAt(text: string, places: readonly Match[], by: string): string {
  let out = ''
  let at = 0
  for (const { start, end } of places) {
    out += text.slice(at, start) + by
    at = end
  }
  return out + text.slice(at)
}

export function findTarget(open: OpenNote, editable: boolean): FindTarget {
  let matches: Match[] = []

  const rangeOf = ({ turn, start, end }: Match): Range | null => {
    const node = textOfTurn(turn)?.firstChild
    if (!node || end > (node.textContent?.length ?? 0)) return null
    const range = new Range()
    range.setStart(node, start)
    range.setEnd(node, end)
    return range
  }
  let shown = 0
  /** With the next picture: a replacement is drawn by then. */
  const paint = (active: number) => {
    shown = active
    requestAnimationFrame(draw)
  }
  const draw = () => {
    if (!CSS.highlights) return
    const ranges = matches.slice(0, MARKED).flatMap((match) => rangeOf(match) ?? [])
    CSS.highlights.set(ALL, new Highlight(...ranges))
    const now = matches[shown] && rangeOf(matches[shown])
    if (now) CSS.highlights.set(ACTIVE, new Highlight(now))
    else CSS.highlights.delete(ACTIVE)
  }

  return {
    editable,
    search(query, options, active) {
      matches = open.note.transcript.turns.flatMap(({ id, text }) =>
        findInText(text, query, options).map((start) => ({
          turn: id,
          start,
          end: start + query.length,
        })),
      )
      paint(active)
      return matches.length
    },
    activate(index) {
      paint(index)
      const match = matches[index]
      if (match) textOfTurn(match.turn)?.closest('.vn-turn')?.scrollIntoView({ block: 'center' })
    },
    replaceOne(index, by) {
      const match = matches[index]
      const turn = match && open.turn(match.turn)
      if (!turn) return
      open.edit(replaceTurnText(open.note, turn.id, replaceAt(turn.text, [match], by)))
    },
    replaceAll(by) {
      const byTurn = new Map<string, Match[]>()
      for (const match of matches) {
        byTurn.set(match.turn, [...(byTurn.get(match.turn) ?? []), match])
      }
      const texts = new Map<string, string>()
      for (const [id, places] of byTurn) {
        const turn = open.turn(id)
        if (turn) texts.set(id, replaceAt(turn.text, places, by))
      }
      open.edit(replaceTurnTexts(open.note, texts))
    },
    clear() {
      matches = []
      CSS.highlights?.delete(ALL)
      CSS.highlights?.delete(ACTIVE)
    },
    onDocChanged(listener) {
      let { turns } = open.note.transcript
      return open.subscribe(() => {
        if (open.note.transcript.turns === turns) return
        turns = open.note.transcript.turns
        listener()
      })
    },
  }
}
