import { parseFragment, type DefaultTreeAdapterTypes as T } from 'parse5'
import type { ElementEntry, ParseMap } from './parse-map'
import type { HtmlOp } from './ops'

export interface SlideNote {
  text: string
  where: { kind: 'attr'; name: string } | { kind: 'aside'; sid: number } | null
}

/** attribute conventions, in the order a slide's own attributes are preferred */
const ATTR_NAMES = ['data-notes', 'data-note', 'data-speaker-notes'] as const
const ASIDE_CLASSES = ['notes', 'speaker-notes'] as const
const DEFAULT_ATTR = 'data-notes'

export interface StartTagAttr {
  name: string
  /** attribute span including the whitespace before its name */
  from: number
  to: number
  valueFrom: number
  valueTo: number
  quote: string
  raw: string
}

/** every attribute of a start tag with its source offsets; `raw` is the undecoded value */
export function readStartTagAttrs(startTag: string): StartTagAttr[] {
  const tagName = /^<[^\s/>]+/.exec(startTag)
  if (!tagName) return []
  const attrs = /(\s+)([^\s"'<>/=]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy
  attrs.lastIndex = tagName[0].length
  const out: StartTagAttr[] = []
  let m: RegExpExecArray | null
  while ((m = attrs.exec(startTag))) {
    const from = m.index
    const to = m.index + m[0].length
    const name = m[2]!
    if (m[3] === undefined) {
      out.push({ name, from, to, valueFrom: to, valueTo: to, quote: '', raw: '' })
      continue
    }
    const quoted = m[3]
    const quote = quoted.startsWith('"') ? '"' : quoted.startsWith("'") ? "'" : ''
    const raw = m[4] ?? m[5] ?? m[6] ?? ''
    const valueTo = to - (quote ? 1 : 0)
    const valueFrom = valueTo - raw.length
    out.push({ name, from, to, valueFrom, valueTo, quote, raw })
  }
  return out
}

interface AttrSpan {
  valueFrom: number
  valueTo: number
  quote: string
  raw: string
}

/** locate an attribute in a start tag; `raw` is its undecoded source value */
function findAttr(startTag: string, name: string): AttrSpan | null {
  const found = readStartTagAttrs(startTag).find((a) => a.name.toLowerCase() === name.toLowerCase())
  if (!found) return null
  return {
    valueFrom: found.valueFrom,
    valueTo: found.valueTo,
    quote: found.quote,
    raw: found.raw,
  }
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

/** decode the entities of an attribute value the way the parser would */
export function decodeAttrValue(raw: string): string {
  if (!raw.includes('&')) return normalizeNewlines(raw)
  const fragment = parseFragment(`<x a="${raw.replace(/"/g, '&quot;')}"></x>`)
  const element = fragment.childNodes.find(
    (node): node is T.Element => 'tagName' in node && (node as T.Element).tagName === 'x',
  )
  const value = element?.attrs.find((a) => a.name === 'a')?.value
  return normalizeNewlines(value ?? raw)
}

function isTextNode(node: T.Node): node is T.TextNode {
  return node.nodeName === '#text' && 'value' in node
}

/** the aside's text: entities decoded, `<br>` and `</p>` read as newlines */
function decodeAsideText(html: string): string {
  const fragment = parseFragment(html)
  let out = ''
  const walk = (node: T.Node): void => {
    if (isTextNode(node)) {
      out += node.value
      return
    }
    if ('tagName' in node && (node as T.Element).tagName === 'br') {
      out += '\n'
      return
    }
    if ('childNodes' in node) for (const child of node.childNodes) walk(child)
    if ('tagName' in node && (node as T.Element).tagName === 'p') out += '\n'
  }
  walk(fragment)
  return normalizeNewlines(out).trim()
}

function hasNoteClass(source: string, entry: ElementEntry): boolean {
  const tag = source.slice(entry.startTag[0], entry.startTag[1])
  const cls = findAttr(tag, 'class')
  if (!cls) return false
  const tokens = decodeAttrValue(cls.raw).split(/\s+/)
  return tokens.some((token) => (ASIDE_CLASSES as readonly string[]).includes(token))
}

/** first descendant `<aside>`/`<div>` of the slide carrying a notes class */
function findNoteAside(source: string, map: ParseMap, slide: ElementEntry): ElementEntry | null {
  let best: ElementEntry | null = null
  for (const entry of map.elements) {
    if (entry.sid === slide.sid) continue
    if (entry.range[0] < slide.inner[0] || entry.range[1] > slide.inner[1]) continue
    if (entry.tag !== 'aside' && entry.tag !== 'div') continue
    if (!hasNoteClass(source, entry)) continue
    if (!best || entry.range[0] < best.range[0]) best = entry
  }
  return best
}

export function readSlideNote(source: string, map: ParseMap, slideSid: number): SlideNote {
  const slide = map.bySid.get(slideSid)
  if (!slide) return { text: '', where: null }
  const tag = source.slice(slide.startTag[0], slide.startTag[1])
  for (const name of ATTR_NAMES) {
    const found = findAttr(tag, name)
    if (found) return { text: decodeAttrValue(found.raw), where: { kind: 'attr', name } }
  }
  const aside = findNoteAside(source, map, slide)
  if (aside) {
    const inner = source.slice(aside.inner[0], aside.inner[1])
    return { text: decodeAsideText(inner), where: { kind: 'aside', sid: aside.sid } }
  }
  return { text: '', where: null }
}

function escapeAsideText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** inner HTML for a notes aside: newlines become `<br>`, everything else is text */
function asideHtml(text: string): string {
  return escapeAsideText(text).replace(/\n/g, '<br>')
}

function escapeAttrDouble(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

function otherSlideSids(
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  slideSid: number,
): number[] {
  const out: number[] = []
  const seen = new Set<number>([slideSid])
  for (const sid of sids) {
    if (sid === null || seen.has(sid) || !map.bySid.has(sid)) continue
    seen.add(sid)
    out.push(sid)
  }
  return out
}

function hasAttr(source: string, entry: ElementEntry, name: string): boolean {
  return findAttr(source.slice(entry.startTag[0], entry.startTag[1]), name) !== null
}

interface AsideStyle {
  tag: string
  classText: string
}

function readAsideStyle(
  source: string,
  map: ParseMap,
  sid: number,
  fallbackTag: string,
): AsideStyle | null {
  const entry = map.bySid.get(sid)
  if (!entry) return null
  const tag = source.slice(entry.startTag[0], entry.startTag[1])
  const cls = findAttr(tag, 'class')
  const classText = cls ? decodeAttrValue(cls.raw) : ''
  if (!classText) return null
  return { tag: entry.tag || fallbackTag, classText }
}

/** what the rest of the deck does: the attribute name or the aside style it uses most */
function deckConvention(
  source: string,
  map: ParseMap,
  others: readonly number[],
): { kind: 'attr'; name: string } | { kind: 'aside'; style: AsideStyle } | null {
  const attrCounts = new Map<string, number>()
  let asideCount = 0
  let asideStyle: AsideStyle | null = null
  for (const sid of others) {
    const note = readSlideNote(source, map, sid)
    if (!note.where) continue
    if (note.where.kind === 'attr') {
      attrCounts.set(note.where.name, (attrCounts.get(note.where.name) ?? 0) + 1)
    } else {
      asideCount++
      if (!asideStyle) {
        asideStyle = readAsideStyle(source, map, note.where.sid, 'aside')
        if (!asideStyle) {
          const entry = map.bySid.get(note.where.sid)
          asideStyle = entry
            ? { tag: entry.tag, classText: 'notes' }
            : { tag: 'aside', classText: 'notes' }
        }
      }
    }
  }
  let bestAttr: string | null = null
  let bestCount = 0
  for (const name of ATTR_NAMES) {
    const count = attrCounts.get(name) ?? 0
    if (count > bestCount) {
      bestAttr = name
      bestCount = count
    }
  }
  if (bestAttr && bestCount >= asideCount) return { kind: 'attr', name: bestAttr }
  if (asideStyle && asideCount > 0) return { kind: 'aside', style: asideStyle }
  return null
}

export function writeSlideNoteOps(
  source: string,
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  slideSid: number,
  text: string,
): HtmlOp[] {
  const slide = map.bySid.get(slideSid)
  if (!slide) return []
  const next = normalizeNewlines(text)
  const current = readSlideNote(source, map, slideSid)
  if (current.text === next) return []

  if (current.where?.kind === 'attr') {
    const name = current.where.name
    if (next === '') {
      const others = otherSlideSids(map, sids, slideSid)
      const usedElsewhere = others.some((sid) => hasAttr(source, map.bySid.get(sid)!, name))
      return [{ op: 'set_attr', sid: slideSid, name, value: usedElsewhere ? '' : null }]
    }
    return [{ op: 'set_attr', sid: slideSid, name, value: next }]
  }

  if (current.where?.kind === 'aside') {
    return [{ op: 'set_inner_html', sid: current.where.sid, html: asideHtml(next) }]
  }

  // no notes on this slide yet: follow the convention of the other slides, else data-notes
  const others = otherSlideSids(map, sids, slideSid)
  const convention = deckConvention(source, map, others)
  if (!convention || convention.kind === 'attr') {
    const name = convention?.kind === 'attr' ? convention.name : DEFAULT_ATTR
    return [{ op: 'set_attr', sid: slideSid, name, value: next }]
  }
  const { tag, classText } = convention.style
  const html = `<${tag} class="${escapeAttrDouble(classText)}">${asideHtml(next)}</${tag}>`
  return [{ op: 'insert_html', sid: slideSid, position: 'append', html }]
}
