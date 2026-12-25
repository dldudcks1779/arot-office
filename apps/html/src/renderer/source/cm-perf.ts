import {
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
  type Range,
  type Text,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { t } from '../i18n/locale'

const BASE64_MARKER = ';base64,'
const MIN_BASE64_PAYLOAD_LEN = 256
const MIN_BASE64_LINE_LEN = MIN_BASE64_PAYLOAD_LEN + BASE64_MARKER.length

export const refreshBase64Decorations = StateEffect.define<null>()

function isBase64Code(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 43 ||
    code === 47 ||
    code === 61
  )
}

function formatByteSize(charCount: number): string {
  const approxBytes = Math.round((charCount * 3) / 4)
  if (approxBytes >= 1024 * 1024) return `${(approxBytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(approxBytes / 1024))} KB`
}

class Base64Widget extends WidgetType {
  constructor(
    readonly len: number,
    readonly badgeText: string,
    readonly tooltipText: string,
  ) {
    super()
  }

  eq(other: Base64Widget): boolean {
    return (
      other.len === this.len &&
      other.badgeText === this.badgeText &&
      other.tooltipText === this.tooltipText
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-base64-badge'
    button.title = this.tooltipText
    button.setAttribute('aria-label', this.tooltipText)
    button.textContent = this.badgeText
    button.addEventListener('click', () => {
      const pos = view.posAtDOM(button)
      view.dispatch({ selection: { anchor: pos + 1 }, scrollIntoView: true })
      view.focus()
    })
    return button
  }
}

/** The folds for the payloads on one line. A payload ends at the line break, so a line is scanned on its own. */
function lineBase64Decorations(line: string, lineFrom: number): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = []
  if (line.length < MIN_BASE64_LINE_LEN) return ranges
  let searchAt = 0
  while (searchAt < line.length) {
    const idx = line.indexOf(BASE64_MARKER, searchAt)
    if (idx === -1) break
    const start = idx + BASE64_MARKER.length
    let end = start
    while (end < line.length && isBase64Code(line.charCodeAt(end))) {
      end++
    }
    const len = end - start
    if (len >= MIN_BASE64_PAYLOAD_LEN) {
      const size = formatByteSize(len)
      ranges.push(
        Decoration.replace({
          widget: new Base64Widget(len, t('base64Badge', { size }), t('base64Tooltip', { size })),
          inclusive: false,
        }).range(lineFrom + start, lineFrom + end),
      )
    }
    searchAt = Math.max(start + 1, end)
  }
  return ranges
}

function buildBase64Decorations(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  let offset = 0
  const iter = doc.iterLines()
  while (!iter.next().done) {
    const line = iter.value
    for (const range of lineBase64Decorations(line, offset)) {
      builder.add(range.from, range.to, range.value)
    }
    offset += line.length + 1
  }
  return builder.finish()
}

export const base64Decorations = StateField.define<DecorationSet>({
  create: (state) => buildBase64Decorations(state.doc),
  update(deco, tr) {
    if (tr.effects.some((e) => e.is(refreshBase64Decorations))) {
      return buildBase64Decorations(tr.newDoc)
    }
    if (!tr.docChanged) return deco
    // Only the lines a change touched can gain or lose a payload, and every fold that was on
    // one of them maps into those lines. So the rest keep their folds, moved along with the
    // text, and the touched lines are scanned again: typing costs the length of the line
    // typed in, not of the document.
    const doc = tr.newDoc
    const touched: Array<[number, number]> = []
    tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
      const from = doc.lineAt(fromB).from
      const to = doc.lineAt(toB).to
      const last = touched[touched.length - 1]
      if (last && from <= last[1]) last[1] = Math.max(last[1], to)
      else touched.push([from, to])
    })
    let next = deco.map(tr.changes)
    for (const [from, to] of touched) {
      const add: Range<Decoration>[] = []
      for (let pos = from; pos <= to;) {
        const line = doc.lineAt(pos)
        add.push(...lineBase64Decorations(line.text, line.from))
        pos = line.to + 1
      }
      if (add.length === 0 && next.size === 0) continue
      next = next.update({ filterFrom: from, filterTo: to, filter: () => false, add })
    }
    return next
  },
})

/**
 * Offset of the `>` that closes the start tag `text` begins with, or -1 when the tag does not
 * end within it. A `>` inside a quoted attribute value (`title="a > b"`) is part of the value.
 */
export function startTagEnd(text: string): number {
  let quote = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (quote !== 0) {
      if (code === quote) quote = 0
    } else if (code === 34 /* " */ || code === 39 /* ' */) {
      quote = code
    } else if (code === 62 /* > */) {
      return i
    }
  }
  return -1
}

export function base64FoldExtension(): Extension {
  return [
    base64Decorations,
    EditorView.decorations.compute([base64Decorations, 'selection'], (state) => {
      const decorations = state.field(base64Decorations)
      if (decorations.size === 0) return decorations
      const open = new Set<number>()
      for (const { anchor, head } of state.selection.ranges) {
        for (const pos of anchor === head ? [head] : [anchor, head]) {
          decorations.between(pos, pos, (from, to) => {
            if (from < pos && pos < to) open.add(from)
          })
        }
      }
      return open.size > 0 ? decorations.update({ filter: (from) => !open.has(from) }) : decorations
    }),
  ]
}
