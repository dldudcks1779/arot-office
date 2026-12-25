import { describe, expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { FindOptions } from '@genoffice/ui'
import { findHighlight } from '../src/renderer/source/cm-find'
import { cmFindTarget } from '../src/renderer/source/find-target'

const opts: FindOptions = { matchCase: false, wholeWord: false }

// jsdom has no layout: CodeMirror measures text with Range rectangles that jsdom lacks
Range.prototype.getClientRects = () =>
  Object.assign([], { item: () => null }) as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () =>
  ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }) as DOMRect

function setup(text: string, onActivate?: (from: number, to: number) => void) {
  const changed = new Set<() => void>()
  const view = new EditorView({
    state: EditorState.create({ doc: text, extensions: [findHighlight] }),
    parent: document.body,
    dispatchTransactions: (trs, v) => {
      v.update(trs)
      if (trs.some((tr) => tr.docChanged)) for (const l of changed) l()
    },
  })
  const target = cmFindTarget(
    view,
    (listener) => {
      changed.add(listener)
      return () => changed.delete(listener)
    },
    undefined,
    onActivate,
  )
  return { view, target }
}

describe('cmFindTarget activation hook', () => {
  it('does not activate while searching (typing, option toggles, rescan)', () => {
    const onActivate = vi.fn()
    const { view, target } = setup('foo one foo two foo', onActivate)
    expect(target.search('foo', opts, 0)).toBe(3)
    expect(onActivate).not.toHaveBeenCalled()
    expect(target.search('foo', { matchCase: true, wholeWord: false }, 1)).toBe(3)
    expect(target.search('foo', { matchCase: false, wholeWord: true }, 2)).toBe(3)
    expect(onActivate).not.toHaveBeenCalled()
    expect(target.search('', opts, 0)).toBe(0)
    expect(onActivate).not.toHaveBeenCalled()
    view.destroy()
  })

  it('reports the hit range on activate, next and previous', () => {
    const onActivate = vi.fn()
    const { view, target } = setup('foo one foo two foo', onActivate)
    target.search('foo', opts, 0)
    target.activate(2)
    expect(onActivate).toHaveBeenLastCalledWith(16, 19)
    expect(view.state.selection.main).toMatchObject({ from: 16, to: 19 })
    target.activate(1)
    expect(onActivate).toHaveBeenLastCalledWith(8, 11)
    target.activate(0)
    expect(onActivate).toHaveBeenLastCalledWith(0, 3)
    expect(onActivate.mock.calls).toEqual([
      [16, 19],
      [8, 11],
      [0, 3],
    ])
    view.destroy()
  })

  it('fires on every activate call, even for the already-active index', () => {
    const onActivate = vi.fn()
    const { view, target } = setup('only one hit', onActivate)
    target.search('one', opts, 0)
    target.activate(0)
    target.activate(0)
    expect(onActivate.mock.calls).toEqual([
      [5, 8],
      [5, 8],
    ])
    view.destroy()
  })

  it('ignores an unknown index, empty hits and cleared hits', () => {
    const onActivate = vi.fn()
    const { view, target } = setup('foo one foo', onActivate)
    target.activate(0)
    target.search('missing', opts, 0)
    target.activate(0)
    target.search('foo', opts, 0)
    target.activate(5)
    target.activate(-1)
    expect(onActivate).not.toHaveBeenCalled()
    target.clear()
    target.activate(0)
    expect(onActivate).not.toHaveBeenCalled()
    view.destroy()
  })

  it('reports the new range when the panel re-activates after a replacement', () => {
    const onActivate = vi.fn()
    const { view, target } = setup('foo one foo', onActivate)
    target.search('foo', opts, 0)
    target.replaceOne(0, 'bar')
    expect(onActivate).not.toHaveBeenCalled()
    expect(target.search('foo', opts, 0)).toBe(1)
    expect(onActivate).not.toHaveBeenCalled()
    target.activate(0)
    expect(view.state.doc.toString()).toBe('bar one foo')
    expect(onActivate).toHaveBeenCalledTimes(1)
    expect(onActivate).toHaveBeenCalledWith(8, 11)
    view.destroy()
  })
})
