import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  base64Decorations,
  base64FoldExtension,
  refreshBase64Decorations,
  startTagEnd,
} from '../src/renderer/source/cm-perf'
import {
  SourceEditor,
  type SourceEditorHandle,
  type SourceRange,
} from '../src/renderer/source/SourceEditor'
import { LocaleProvider, t } from '../src/renderer/i18n/locale'
import { zh } from '../src/renderer/i18n/app/zh'
import { en } from '../src/renderer/i18n/app/en'
import { ko } from '../src/renderer/i18n/app/ko'
import type { Lang } from '@genoffice/i18n'

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))

const views: EditorView[] = []
const cleanups: Array<() => void> = []

afterEach(() => {
  while (views.length > 0) views.pop()!.destroy()
  cleanups.splice(0).forEach((cleanup) => cleanup())
  vi.unstubAllGlobals()
})

function mount(element: React.ReactElement): { container: HTMLElement; root: Root } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(element))
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return { container, root }
}

function collectBase64Ranges(state: EditorState): Array<[number, number]> {
  const deco = state.field(base64Decorations)
  const ranges: Array<[number, number]> = []
  deco.between(0, state.doc.length, (from, to) => {
    ranges.push([from, to])
  })
  return ranges
}

/** every fold with the size its badge shows, as a scan of the whole document makes them */
function foldsOf(state: EditorState): string[] {
  const folds: string[] = []
  state.field(base64Decorations).between(0, state.doc.length, (from, to, value) => {
    folds.push(`${from}-${to}:${(value.spec.widget as { len: number }).len}`)
  })
  return folds
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('HTML source editor performance and correctness', () => {
  it('collapses base64 payloads (>= 256 chars) without altering offsets and rescans on edit/deletion', () => {
    const exact256 = 'A'.repeat(256)
    const src = `;base64,${exact256}`
    const state = EditorState.create({
      doc: src,
      extensions: [base64FoldExtension()],
    })
    expect(state.doc.toString()).toBe(src)
    const ranges = collectBase64Ranges(state)
    expect(ranges).toHaveLength(1)
    expect(src.slice(ranges[0]![0], ranges[0]![1])).toBe(exact256)

    // Deleting the ;base64, marker must clear the decoration instead of leaving a stale badge
    const deleted = state.update({ changes: { from: 0, to: 8, insert: '' } }).state
    expect(collectBase64Ranges(deleted)).toHaveLength(0)

    // Shrinking the payload below 256 chars must also clear the decoration
    const shrunk = state.update({ changes: { from: 8, to: 108, insert: '' } }).state
    expect(collectBase64Ranges(shrunk)).toHaveLength(0)
  })

  it('renders base64 badge text and tooltip through i18n and updates on language change', () => {
    const b64 = 'B'.repeat(400)
    const src = `<p>Before</p><img src="data:image/png;base64,${b64}"><p>After</p>`
    const host = document.createElement('div')
    document.body.appendChild(host)
    cleanups.push(() => host.remove())

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: src,
        extensions: [base64FoldExtension()],
      }),
    })
    views.push(view)

    const badge = host.querySelector('.cm-base64-badge') as HTMLElement | null
    expect(badge).not.toBeNull()
    // Default moduleLang is 'zh': must use translated strings, not hard-coded English
    expect(badge!.textContent).toBe(t('base64Badge', { size: '1 KB' }))
    expect(badge!.textContent).toBe(zh.base64Badge.replace('{size}', '1 KB'))
    expect(badge!.getAttribute('title')).toBe(zh.base64Tooltip.replace('{size}', '1 KB'))
    expect(badge!.getAttribute('title')).not.toBe(en.base64Tooltip.replace('{size}', '1 KB'))

    // Live language switch via LocaleProvider updates the rendered badge
    let onLangChange: ((next: Lang) => void) | null = null
    vi.stubGlobal('htmlApi', {
      onLanguageChanged: (cb: (next: Lang) => void) => {
        onLangChange = cb
        return () => {
          onLangChange = null
        }
      },
    })
    const ref = { current: null as SourceEditorHandle | null }
    const { container } = mount(
      createElement(
        LocaleProvider,
        { initial: 'en' },
        createElement(SourceEditor, {
          ref,
          className: 'source-editor',
          initialText: src,
          onChange: () => {},
          onCursor: () => {},
        }),
      ),
    )

    const enBadge = container.querySelector('.cm-base64-badge') as HTMLElement | null
    expect(enBadge).not.toBeNull()
    expect(enBadge!.textContent).toBe(en.base64Badge.replace('{size}', '1 KB'))
    expect(enBadge!.getAttribute('title')).toBe(en.base64Tooltip.replace('{size}', '1 KB'))

    act(() => {
      onLangChange?.('ko')
    })
    const koBadge = container.querySelector('.cm-base64-badge') as HTMLElement | null
    expect(koBadge).not.toBeNull()
    expect(koBadge!.textContent).toBe(ko.base64Badge.replace('{size}', '1 KB'))
    expect(koBadge!.getAttribute('title')).toBe(ko.base64Tooltip.replace('{size}', '1 KB'))

    // Direct refreshBase64Decorations effect also picks up the current language
    view.dispatch({ effects: refreshBase64Decorations.of(null) })
    expect(host.querySelector('.cm-base64-badge')?.textContent).toBe(
      ko.base64Badge.replace('{size}', '1 KB'),
    )
  })

  it('defers source extensions while hidden and keeps them available for large documents', async () => {
    const ref = { current: null as SourceEditorHandle | null }
    const b64 = 'C'.repeat(400)
    const smallDoc = `<div>\n  <img src="data:image/png;base64,${b64}">\n</div>`
    const props = {
      ref,
      className: 'source-editor',
      initialText: smallDoc,
      onChange: () => {},
      onCursor: () => {},
    }

    const { container, root } = mount(createElement(SourceEditor, { ...props, visible: false }))
    expect(container.querySelector('.cm-foldGutter')).toBeNull()
    expect(container.querySelector('.cm-base64-badge')).toBeNull()

    // Revealing the source pane enables full HTML/chrome extensions and base64 folding
    act(() => {
      root.render(createElement(SourceEditor, { ...props, visible: true }))
    })
    expect(container.querySelector('.cm-foldGutter')).not.toBeNull()
    expect(container.querySelector('.cm-base64-badge')).not.toBeNull()

    const largeDoc = `<div class="big">\n<img src="data:image/png;base64,${b64}">\n${'<p>line</p>\n'.repeat(26_000)}\n</div>`
    act(() => {
      ref.current?.setDoc(largeDoc)
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(container.querySelector('.cm-foldGutter')).not.toBeNull()
    expect(container.querySelector('.cm-base64-badge')).not.toBeNull()

    // The source pane can be hidden and shown again without resetting the document.
    act(() => {
      ref.current?.setDoc(smallDoc)
    })
    await act(async () => {
      await Promise.resolve()
    })
    act(() => root.render(createElement(SourceEditor, { ...props, visible: false })))
    expect(container.querySelector('.cm-foldGutter')).toBeNull()
    act(() => root.render(createElement(SourceEditor, { ...props, visible: true })))
    expect(container.querySelector('.cm-foldGutter')).not.toBeNull()
  })

  it('opens a payload for editing when its badge is activated', () => {
    const src = '<img src="data:image/png;base64,' + 'A'.repeat(400) + '">'
    const view = new EditorView({
      state: EditorState.create({ doc: src, extensions: base64FoldExtension() }),
      parent: document.body,
    })
    views.push(view)
    const badge = view.dom.querySelector<HTMLButtonElement>('.cm-base64-badge')!
    const [[from, to]] = collectBase64Ranges(view.state)
    badge.click()
    expect(view.state.selection.main.head).toBeGreaterThan(from)
    expect(view.state.selection.main.head).toBeLessThan(to)
    expect(view.dom.querySelector('.cm-base64-badge')).toBeNull()
    expect(view.state.doc.toString()).toBe(src)
    view.dispatch({ selection: { anchor: 0 } })
    expect(view.dom.querySelector('.cm-base64-badge')).not.toBeNull()
  })

  it('preserves undo cleanly after setDoc adopts save-time image rewrites', () => {
    const ref = { current: null as SourceEditorHandle | null }
    const initial = '<p>Hello</p><img src="data:image/png;base64,AAAA">'
    const changes: string[] = []
    mount(
      createElement(SourceEditor, {
        ref,
        className: 'source-editor',
        initialText: initial,
        onChange: (next) => changes.push(next),
        onCursor: () => {},
      }),
    )

    // Simulate a user edit (Hello -> World)
    act(() => {
      ref.current?.applyPatches([{ from: 3, to: 8, text: 'World' }], false)
    })
    expect(ref.current?.canUndo()).toBe(true)

    // Simulate doSave adopting an image rewrite via setDoc
    const adopted = '<p>World</p><img src="assets/img.png">'
    act(() => {
      ref.current?.setDoc(adopted)
    })
    expect(ref.current?.canUndo()).toBe(true)

    // Undo must cleanly restore the prior state without corrupting/appending text
    act(() => {
      while (ref.current?.canUndo()) {
        if (!ref.current.undo()) break
      }
    })
    expect(changes.at(-1)).toBe(initial)
    expect(changes.at(-1)).not.toContain('assets/img.pngHello')
  })

  it('keeps the folds a scan of the whole document would make, through any run of edits', () => {
    const next = rng(20261220)
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!
    const inserts = [
      'x',
      ' ',
      '\n',
      '\n\n',
      '"',
      ';base64,',
      'data:image/png;base64,' + 'Q'.repeat(300),
      'Z'.repeat(260),
      'A'.repeat(40),
      '<p>' + 'word '.repeat(70) + '</p>',
      '=',
      '-',
    ]
    let state = EditorState.create({
      doc: [
        '<body>',
        `<img src="data:image/png;base64,${'A'.repeat(300)}">`,
        '<p>' + 'word '.repeat(80) + '</p>',
        `<a href="data:x;base64,${'B'.repeat(255)}">short</a> <i>;base64,${'C'.repeat(256)}</i>`,
        `<img src="data:image/png;base64,${'D'.repeat(900)}"><img src="data:image/gif;base64,${'E'.repeat(400)}">`,
        '</body>',
      ].join('\n'),
      extensions: [base64FoldExtension()],
    })
    for (let step = 0; step < 1500; step++) {
      const length = state.doc.length
      const specs: Array<{ from: number; to: number; insert: string }> = []
      // one to three changes per transaction, in ascending order and not overlapping
      let from = Math.floor(next() * (length + 1))
      for (let n = 1 + Math.floor(next() * 3); n > 0 && from <= length; n--) {
        const span = next() < 0.5 ? 0 : Math.floor(next() * next() * 400)
        const to = Math.min(length, from + span)
        specs.push({ from, to, insert: next() < 0.3 ? '' : pick(inserts) })
        from = to + 1 + Math.floor(next() * 600)
      }
      state = state.update({ changes: specs }).state
      const scanned = EditorState.create({ doc: state.doc, extensions: [base64FoldExtension()] })
      expect(foldsOf(state)).toEqual(foldsOf(scanned))
    }
    // the run must have exercised documents with folds, not drifted into an empty one
    expect(state.doc.length).toBeGreaterThan(1000)
  })

  it('scans only the line that was typed in, leaving the folds of other lines as they are', () => {
    const doc = [
      `<img src="data:image/png;base64,${'A'.repeat(4000)}">`,
      '<p>' + 'word '.repeat(100) + '</p>',
      `<img src="data:image/png;base64,${'B'.repeat(4000)}">`,
    ].join('\n')
    const state = EditorState.create({ doc, extensions: [base64FoldExtension()] })
    const widgets = (s: EditorState) => {
      const found: unknown[] = []
      s.field(base64Decorations).between(0, s.doc.length, (_from, _to, value) => {
        found.push(value.spec.widget)
      })
      return found
    }
    const before = widgets(state)
    expect(before).toHaveLength(2)

    // a long line with no payload: a scan of the whole document would make both badges anew
    const typed = state.update({ changes: { from: doc.indexOf('word') + 2, insert: 'x' } }).state
    const after = widgets(typed)
    expect(after[0]).toBe(before[0])
    expect(after[1]).toBe(before[1])
    expect(foldsOf(typed)).toEqual(
      foldsOf(EditorState.create({ doc: typed.doc, extensions: [base64FoldExtension()] })),
    )

    // typing in a line that has a payload scans that line and no other
    const inFirst = state.update({ changes: { from: 2, insert: 'x' } }).state
    const afterFirst = widgets(inFirst)
    expect(afterFirst[0]).not.toBe(before[0])
    expect(afterFirst[1]).toBe(before[1])
  })

  it('finds where a start tag ends past a > inside a quoted attribute value', () => {
    expect(startTagEnd('<p>text</p>')).toBe(2)
    expect(startTagEnd('<section data-note="a > b" class="hero">x')).toBe(39)
    expect(startTagEnd("<a title='1 > 0' href=x>y")).toBe(23)
    expect(startTagEnd('<a onclick="if (a > b) go(\'>\')">y')).toBe(31)
    // the tag does not end inside the text handed over
    expect(startTagEnd('<img src="data:image/png;base64,AAAA')).toBe(-1)
    expect(startTagEnd('<div class="hero"')).toBe(-1)
  })

  it('shows a large element by selecting its whole start tag, and leaves a folded payload folded', () => {
    const ref = { current: null as SourceEditorHandle | null }
    const image = `<img alt="chart" src="data:image/png;base64,${'A'.repeat(20_000)}">`
    const section = `<section data-note="a > b" class="hero">${'<p>row</p>'.repeat(1200)}</section>`
    const doc = `<body>\n${image}\n${section}\n</body>`
    const { container } = mount(
      createElement(SourceEditor, {
        ref,
        className: 'source-editor',
        initialText: doc,
        onChange: () => {},
        onCursor: () => {},
      }),
    )
    expect(container.querySelectorAll('.cm-base64-badge')).toHaveLength(1)

    const sectionAt = doc.indexOf('<section')
    act(() => ref.current?.revealRange(sectionAt, sectionAt + section.length, false))
    expect(ref.current?.getSelection()?.text).toBe('<section data-note="a > b" class="hero">')

    // the image's start tag is the whole element and runs past the part that is looked at:
    // the selection stops in front of the payload rather than inside it
    const imageAt = doc.indexOf('<img')
    act(() => ref.current?.revealRange(imageAt, imageAt + image.length, false))
    expect(ref.current?.getSelection()?.text).toBe('<img alt="chart" src="data:image/png;base64,')
    expect(container.querySelectorAll('.cm-base64-badge')).toHaveLength(1)
  })

  it('hands the redact command the text that was selected when the menu opened', () => {
    const ref = { current: null as SourceEditorHandle | null }
    const doc = '<p>public</p><p>secret-token</p><p>tail</p>'
    const asked: SourceRange[] = []
    const { container } = mount(
      createElement(SourceEditor, {
        ref,
        className: 'source-editor',
        initialText: doc,
        onChange: () => {},
        onCursor: () => {},
        onRedact: (range) => asked.push(range),
      }),
    )
    const from = doc.indexOf('secret-token')
    const to = from + 'secret-token'.length
    const openMenu = () => {
      act(() => ref.current?.revealRange(from, to, false))
      act(() => {
        container
          .querySelector('.source-editor')!
          .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      })
    }
    const choose = () =>
      act(() => container.querySelector<HTMLElement>('.source-ctx-item')!.click())

    openMenu()
    choose()
    expect(asked.at(-1)).toEqual({ from, to, text: 'secret-token' })

    // The page changes under the open menu (an AI edit lands, a key is pressed): the offsets
    // now cover other words. The caller is told what was selected, so it can see they differ.
    openMenu()
    act(() => {
      ref.current?.applyPatches([{ from: 0, to: 0, text: '<h1>New heading</h1>' }], false)
    })
    choose()
    const stale = asked.at(-1)!
    expect(stale.text).toBe('secret-token')
    const now = '<h1>New heading</h1>' + doc
    expect(now.slice(stale.from, stale.to)).not.toBe(stale.text)
  })
})
