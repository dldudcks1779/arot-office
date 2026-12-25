import { Compartment, EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { buildFindTarget } from '../src/renderer/source/plain-find'
function fixture() {
  const readOnly = new Compartment()
  let state = EditorState.create({
    doc: 'cat cat',
    extensions: [readOnly.of(EditorState.readOnly.of(false))],
  })
  const view = {
    get state() {
      return state
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state
    },
  } as unknown as EditorView
  const target = buildFindTarget(view, () => () => {})
  target.search('cat', { matchCase: false, wholeWord: false }, 0)
  return {
    target,
    text: () => state.doc.toString(),
    lock: () => {
      state = state.update({ effects: readOnly.reconfigure(EditorState.readOnly.of(true)) }).state
    },
  }
}
describe('source find replacements respect live read-only state', () => {
  it.each(['one', 'all'])('refuses replace %s after the document becomes read-only', (kind) => {
    const f = fixture()
    f.lock()
    expect(f.target.editable).toBe(false)
    if (kind === 'one') f.target.replaceOne(0, 'dog')
    else f.target.replaceAll('dog')
    expect(f.text()).toBe('cat cat')
  })
  it('still replaces editable source text', () => {
    const f = fixture()
    f.target.replaceAll('dog')
    expect(f.text()).toBe('dog dog')
  })
})
