import { useCallback, useRef, useState } from 'react'
import { noteEdit, noteOfLayer, type Note } from './draw/annotation'
import type { ImageDocument } from './engine/image-document'

/** A note in the user's hands: drawn by the page, not yet a layer. */
export interface LiveNote {
  note: Note
  /** the layer it will replace; absent for a new note */
  layer?: number
  /** its words are being typed */
  typing: boolean
}

export interface Notes {
  live: LiveNote | null
  selected: number | null
  select(layer: number | null): void
  /** Shows the note as it would be. Its layer is out of sight meanwhile. */
  show(live: LiveNote | null): void
  /** Makes the note a layer: one undo step, or none when nothing changed. */
  keep(live: LiveNote): Promise<void>
  remove(layer: number): Promise<void>
}

export function useNotes(doc: ImageDocument): Notes {
  const [live, setLive] = useState<LiveNote | null>(null)
  const [selected, select] = useState<number | null>(null)
  const hidden = useRef<number | undefined>(undefined)

  const show = useCallback(
    (next: LiveNote | null) => {
      if (hidden.current !== next?.layer) {
        hidden.current = next?.layer
        doc.tryOut(
          next?.layer === undefined
            ? []
            : [{ op: 'updateLayer', layer: next.layer, visible: false }],
        )
      }
      setLive(next)
    },
    [doc],
  )

  const remove = useCallback(
    async (layer: number) => {
      select(null)
      hidden.current = undefined
      await doc.apply('deleteNote', [{ op: 'deleteLayer', layer }])
      setLive(null)
    },
    [doc],
  )

  const keep = useCallback(
    async ({ note, layer }: LiveNote) => {
      if (note.kind === 'text' && !note.text.trim()) {
        if (layer !== undefined) await remove(layer)
        else show(null)
        return
      }
      const before = doc.getView()!.info.layers.find((l) => l.id === layer)
      if (before && JSON.stringify(noteOfLayer(before)) === JSON.stringify(note)) {
        show(null)
        return
      }
      // the words stop being a text field at once, and stay drawn until the layer is there
      const kept: LiveNote = { note, layer, typing: false }
      setLive(kept)
      hidden.current = undefined
      const { commands, drawn } = noteEdit(note, layer)
      await doc.apply(`${note.kind}Note`, commands, drawn)
      select(layer ?? doc.getView()!.info.layers.at(-1)!.id)
      // a large photo takes a moment; whoever opened the words meanwhile is still typing
      setLive((now) => (now === kept ? null : now))
    },
    [doc, remove, show],
  )

  return { live, selected, select, show, keep, remove }
}
