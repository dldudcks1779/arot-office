// @vitest-environment jsdom
/** Words opened again while the move before them is still being saved stay open. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import type { TextNote } from '../src/renderer/draw/annotation'
import type { ImageDocument } from '../src/renderer/engine/image-document'
import { useNotes, type Notes } from '../src/renderer/use-notes'

vi.mock('../src/renderer/draw/annotation', async (original) => ({
  ...(await original<typeof import('../src/renderer/draw/annotation')>()),
  // the drawing needs a canvas, which this environment has not
  noteEdit: () => ({ commands: [], drawn: [] }),
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const WORDS = { kind: 'text', text: 'hello', at: { x: 10, y: 10 }, size: 20 } as unknown as TextNote

describe('useNotes', () => {
  it('does not close the words that were opened while a move was being saved', async () => {
    let saved: () => void = () => undefined
    const doc = {
      apply: () => new Promise<void>((resolve) => (saved = resolve)),
      tryOut: vi.fn(),
      getView: () => ({ info: { layers: [{ id: 2 }] } }),
    } as unknown as ImageDocument
    let notes!: Notes
    const Page = () => {
      notes = useNotes(doc)
      return null
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(Page)))

    let keeping!: Promise<void>
    await act(async () => {
      keeping = notes.keep({ note: WORDS, layer: 2, typing: false })
    })
    expect(notes.live).toMatchObject({ layer: 2, typing: false })
    await act(async () => notes.show({ note: WORDS, layer: 2, typing: true }))
    await act(async () => {
      saved()
      await keeping
    })
    expect(notes.live).toMatchObject({ layer: 2, typing: true })
    expect(notes.selected).toBe(2)

    // with nobody typing, the finished save puts the note down
    await act(async () => {
      keeping = notes.keep({ note: WORDS, layer: 2, typing: true })
    })
    await act(async () => {
      saved()
      await keeping
    })
    expect(notes.live).toBeNull()
    await act(async () => root.unmount())
  })
})
