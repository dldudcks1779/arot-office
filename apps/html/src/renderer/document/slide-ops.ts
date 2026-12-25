import { escapeText, type HtmlOp } from './ops'
import type { ElementEntry, ParseMap } from './parse-map'
import { decodeAttrValue, readStartTagAttrs, type StartTagAttr } from './slide-notes'

/** classes a deck's script puts on the one slide it shows */
const SHOWN_CLASSES = [
  'active',
  'current',
  'present',
  'is-active',
  'is-current',
  'show',
  'shown',
  'visible',
  'is-shown',
  'is-visible',
  'swiper-slide-active',
  'remark-visible',
  'bespoke-marp-active',
  'bespoke-active',
] as const

const NOTE_ATTRS = ['data-notes', 'data-note', 'data-speaker-notes'] as const

function slideEntry(
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  index: number,
): ElementEntry | null {
  if (!Number.isInteger(index) || index < 0 || index >= sids.length) return null
  const sid = sids[index]
  if (sid === null || sid === undefined) return null
  return map.bySid.get(sid) ?? null
}

/** every slide must live under the same parent; null sids (script-made slides) are not checked */
function sharedParent(map: ParseMap, sids: ReadonlyArray<number | null>): boolean {
  let parent: number | null | undefined
  let seen = 0
  for (const sid of sids) {
    if (sid === null || sid === undefined) continue
    const entry = map.bySid.get(sid)
    if (!entry) return false
    if (seen === 0) parent = entry.parentSid
    else if (entry.parentSid !== parent) return false
    seen++
  }
  return seen > 0
}

interface SlideState {
  entry: ElementEntry
  startTag: string
  classes: string[]
  hidden: boolean
  ariaHidden: string | null
  display: string | null
}

function readDisplay(style: string): string | null {
  let found: string | null = null
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':')
    if (i < 0) continue
    if (decl.slice(0, i).trim().toLowerCase() !== 'display') continue
    const value = decl
      .slice(i + 1)
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
    if (value) found = value
  }
  return found
}

/** replace or remove the inline display declaration, keeping the other declarations */
function writeDisplay(style: string, display: string | null): string {
  const kept: string[] = []
  for (const raw of style.split(';')) {
    const decl = raw.trim()
    if (!decl) continue
    const i = decl.indexOf(':')
    if (i >= 0 && decl.slice(0, i).trim().toLowerCase() === 'display') continue
    kept.push(decl)
  }
  if (display !== null && display !== '') kept.push(`display: ${display}`)
  return kept.join('; ')
}

function readSlideState(source: string, entry: ElementEntry): SlideState {
  const startTag = source.slice(entry.startTag[0], entry.startTag[1])
  const attrs = readStartTagAttrs(startTag)
  const byName = new Map<string, StartTagAttr>()
  for (const attr of attrs) {
    const name = attr.name.toLowerCase()
    if (!byName.has(name)) byName.set(name, attr)
  }
  const classAttr = byName.get('class')
  const classes = classAttr ? decodeAttrValue(classAttr.raw).split(/\s+/).filter(Boolean) : []
  const aria = byName.get('aria-hidden')
  const style = byName.get('style')
  const styleRaw = style ? decodeAttrValue(style.raw) : null
  return {
    entry,
    startTag,
    classes,
    hidden: byName.has('hidden'),
    ariaHidden: aria ? decodeAttrValue(aria.raw).trim().toLowerCase() : null,
    display: styleRaw !== null ? readDisplay(styleRaw) : null,
  }
}

interface DeckAnalysis {
  index: number
  states: Array<SlideState | null>
  /** known classes only the shown slide carries */
  shownClasses: string[]
  hidden: { differs: boolean; hiddenValue: boolean; shownValue: boolean }
  ariaHidden: { differs: boolean; hiddenValue: string | null; shownValue: string | null }
  display: { differs: boolean; hiddenValue: string | null; shownValue: string | null }
}

/** the single value all hidden slides share, or undefined when they disagree */
function uniform<T>(values: readonly T[]): T | undefined {
  const first = values[0]!
  return values.every((value) => value === first) ? first : undefined
}

/** work out which slide the source marks as shown and how the other slides are hidden */
function analyzeDeck(
  source: string,
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
): DeckAnalysis | null {
  const states: Array<SlideState | null> = []
  const indices: number[] = []
  for (let i = 0; i < sids.length; i++) {
    const sid = sids[i]
    const entry = sid === null || sid === undefined ? null : (map.bySid.get(sid) ?? null)
    const state = entry ? readSlideState(source, entry) : null
    states.push(state)
    if (state) indices.push(i)
  }
  if (indices.length === 0) return null

  let index = -1
  for (const name of SHOWN_CLASSES) {
    const owners = indices.filter((i) => states[i]!.classes.includes(name))
    if (owners.length === 1) {
      index = owners[0]!
      break
    }
  }
  const n = indices.length
  if (index < 0 && n >= 2) {
    const withoutHidden = indices.filter((i) => !states[i]!.hidden)
    if (withoutHidden.length === 1) index = withoutHidden[0]!
  }
  if (index < 0 && n >= 2) {
    const withoutAria = indices.filter((i) => states[i]!.ariaHidden !== 'true')
    if (withoutAria.length === 1) index = withoutAria[0]!
  }
  if (index < 0 && n >= 2) {
    const counts = new Map<string | null, number>()
    for (const i of indices) {
      const value = states[i]!.display
      counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    const noneCount = counts.get('none') ?? 0
    if (noneCount === n - 1) {
      index = indices.find((i) => states[i]!.display !== 'none') ?? -1
    } else if (n >= 3) {
      for (const [value, count] of counts) {
        if (count !== n - 1) continue
        const odd = indices.find((i) => states[i]!.display !== value)
        if (odd !== undefined) {
          index = odd
          break
        }
      }
    }
  }

  if (index < 0) {
    return {
      index: -1,
      states,
      shownClasses: [],
      hidden: { differs: false, hiddenValue: false, shownValue: false },
      ariaHidden: { differs: false, hiddenValue: null, shownValue: null },
      display: { differs: false, hiddenValue: null, shownValue: null },
    }
  }

  const shownClasses = SHOWN_CLASSES.filter(
    (name) =>
      states[index]!.classes.includes(name) &&
      indices.filter((i) => states[i]!.classes.includes(name)).length === 1,
  )
  const shown = states[index]!
  const others = indices.filter((i) => i !== index).map((i) => states[i]!)
  if (others.length === 0) {
    return {
      index,
      states,
      shownClasses,
      hidden: { differs: false, hiddenValue: shown.hidden, shownValue: shown.hidden },
      ariaHidden: { differs: false, hiddenValue: shown.ariaHidden, shownValue: shown.ariaHidden },
      display: { differs: false, hiddenValue: shown.display, shownValue: shown.display },
    }
  }
  // only a hidden state the hidden slides agree on can be copied to or from a slide
  const hiddenUniform = uniform(others.map((s) => s.hidden))
  const ariaUniform = uniform(others.map((s) => s.ariaHidden))
  const displayUniform = uniform(others.map((s) => s.display))
  const hiddenDiffers = hiddenUniform !== undefined && shown.hidden !== hiddenUniform
  const ariaDiffers = ariaUniform !== undefined && shown.ariaHidden !== ariaUniform
  const displayDiffers = displayUniform !== undefined && shown.display !== displayUniform
  return {
    index,
    states,
    shownClasses,
    hidden: {
      differs: hiddenDiffers,
      hiddenValue: hiddenDiffers ? hiddenUniform! : shown.hidden,
      shownValue: shown.hidden,
    },
    ariaHidden: {
      differs: ariaDiffers,
      hiddenValue: ariaDiffers ? ariaUniform! : shown.ariaHidden,
      shownValue: shown.ariaHidden,
    },
    display: {
      differs: displayDiffers,
      hiddenValue: displayDiffers ? displayUniform! : shown.display,
      shownValue: shown.display,
    },
  }
}

interface StateChanges {
  setAttrs: Map<string, string | null>
  display: string | null | undefined
}

/** turn a shown-state slide into the hidden-state the other slides have */
function hiddenChangesFor(analysis: DeckAnalysis, state: SlideState): StateChanges {
  const setAttrs = new Map<string, string | null>()
  let display: string | null | undefined
  if (analysis.hidden.differs && state.hidden !== analysis.hidden.hiddenValue) {
    setAttrs.set('hidden', analysis.hidden.hiddenValue ? '' : null)
  }
  if (analysis.ariaHidden.differs && state.ariaHidden !== analysis.ariaHidden.hiddenValue) {
    setAttrs.set('aria-hidden', analysis.ariaHidden.hiddenValue)
  }
  if (analysis.display.differs && state.display !== analysis.display.hiddenValue) {
    display = analysis.display.hiddenValue
  }
  return { setAttrs, display }
}

function escapeAttrDouble(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

function escapeAttrSingle(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/'/g, '&#39;')
}

function startTagInsertPoint(startTag: string): number {
  const m = /\s*\/?>$/.exec(startTag)
  return m ? m.index : startTag.length
}

interface TagChanges {
  /** class tokens to drop (the shown marks) */
  removeClasses?: ReadonlySet<string> | null
  /** lower-case attribute names to drop entirely */
  dropAttrs?: ReadonlySet<string>
  /** lower-case name -> new decoded value, or null to remove */
  setAttrs?: ReadonlyMap<string, string | null>
  /** undefined: leave display alone; null: drop the display declaration */
  display?: string | null
  /** old id -> new id for references inside a copy */
  idMap?: ReadonlyMap<string, string> | null
}

/** rewrite a start tag's attributes in place; everything not touched stays byte-identical */
function transformStartTag(startTag: string, changes: TagChanges): string {
  const attrs = readStartTagAttrs(startTag)
  const replacements: Array<{ from: number; to: number; text: string }> = []
  const present = new Set<string>()
  const additions: string[] = []

  for (const attr of attrs) {
    const name = attr.name.toLowerCase()
    present.add(name)
    const decoded = decodeAttrValue(attr.raw)
    let action: { kind: 'remove' } | { kind: 'set'; value: string } | null = null

    if (changes.dropAttrs?.has(name)) action = { kind: 'remove' }
    if (!action && changes.idMap) {
      const map = changes.idMap
      if (name === 'id' || name === 'for') {
        const mapped = map.get(decoded)
        if (mapped !== undefined) action = { kind: 'set', value: mapped }
      } else if (name === 'href') {
        if (decoded.startsWith('#')) {
          const mapped = map.get(decoded.slice(1))
          if (mapped !== undefined) action = { kind: 'set', value: `#${mapped}` }
        }
      } else if (
        name === 'aria-labelledby' ||
        name === 'aria-describedby' ||
        name === 'aria-controls'
      ) {
        const tokens = decoded.split(/\s+/).filter(Boolean)
        let changed = false
        const next = tokens.map((token) => {
          const mapped = map.get(token)
          if (mapped === undefined) return token
          changed = true
          return mapped
        })
        if (changed) action = { kind: 'set', value: next.join(' ') }
      } else if (name.startsWith('data-')) {
        const mapped = map.get(decoded)
        if (mapped !== undefined) action = { kind: 'set', value: mapped }
      }
    }
    if (!action && changes.removeClasses?.size && name === 'class') {
      const tokens = decoded.split(/\s+/).filter(Boolean)
      const kept = tokens.filter((token) => !changes.removeClasses!.has(token))
      if (kept.length !== tokens.length) {
        action = kept.length ? { kind: 'set', value: kept.join(' ') } : { kind: 'remove' }
      }
    }
    if (!action && changes.setAttrs?.has(name)) {
      const value = changes.setAttrs.get(name)
      action = value === null || value === undefined ? { kind: 'remove' } : { kind: 'set', value }
    }
    if (!action && changes.display !== undefined && name === 'style') {
      const nextStyle = writeDisplay(decoded, changes.display)
      if (nextStyle !== decoded) {
        action = nextStyle === '' ? { kind: 'remove' } : { kind: 'set', value: nextStyle }
      }
    }

    if (action?.kind === 'remove') {
      replacements.push({ from: attr.from, to: attr.to, text: '' })
    } else if (action?.kind === 'set') {
      const value = action.value
      if (attr.quote === '"') {
        replacements.push({
          from: attr.valueFrom,
          to: attr.valueTo,
          text: escapeAttrDouble(value),
        })
      } else if (attr.quote === "'") {
        replacements.push({
          from: attr.valueFrom,
          to: attr.valueTo,
          text: escapeAttrSingle(value),
        })
      } else {
        replacements.push({
          from: attr.valueFrom,
          to: attr.valueTo,
          text: `"${escapeAttrDouble(value)}"`,
        })
      }
    }
  }

  if (changes.setAttrs) {
    for (const [name, value] of changes.setAttrs) {
      if (value === null || present.has(name)) continue
      additions.push(`${name}="${escapeAttrDouble(value)}"`)
    }
  }
  if (changes.display !== undefined && changes.display !== null && !present.has('style')) {
    additions.push(`style="${escapeAttrDouble(`display: ${changes.display}`)}"`)
  }
  if (additions.length > 0) {
    const at = startTagInsertPoint(startTag)
    replacements.push({ from: at, to: at, text: ` ${additions.join(' ')}` })
  }
  if (replacements.length === 0) return startTag

  replacements.sort((a, b) => b.from - a.from || b.to - a.to)
  let out = startTag
  for (const r of replacements) out = out.slice(0, r.from) + r.text + out.slice(r.to)
  return out
}

interface IndentInfo {
  ownLine: boolean
  prefix: string
  newline: string
}

function indentInfo(source: string, entry: ElementEntry): IndentInfo {
  const lineStart = source.lastIndexOf('\n', entry.range[0] - 1) + 1
  const prefix = source.slice(lineStart, entry.range[0])
  const after = source.slice(entry.range[1])
  const ownLine = /^[ \t]*$/.test(prefix) && /^[ \t]*(\r?\n|$)/.test(after)
  const lineEnd = /^[ \t]*(\r?\n)/.exec(after)
  const newline = lineEnd ? lineEnd[1]! : source.includes('\r\n') ? '\r\n' : '\n'
  return { ownLine, prefix, newline }
}

function shownClassSet(analysis: DeckAnalysis): Set<string> | null {
  return analysis.shownClasses.length > 0 ? new Set(analysis.shownClasses) : null
}

function insertionFor(source: string, entry: ElementEntry, html: string): string {
  const info = indentInfo(source, entry)
  return info.ownLine ? info.newline + info.prefix + html : html
}

function collectUsedIds(source: string, map: ParseMap): Set<string> {
  const used = new Set<string>()
  for (const entry of map.elements) {
    const startTag = source.slice(entry.startTag[0], entry.startTag[1])
    const attr = readStartTagAttrs(startTag).find((a) => a.name.toLowerCase() === 'id')
    if (!attr) continue
    const id = decodeAttrValue(attr.raw)
    if (id) used.add(id)
  }
  return used
}

export function duplicateSlideOps(
  source: string,
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  index: number,
): HtmlOp[] | null {
  if (!sharedParent(map, sids)) return null
  const slide = slideEntry(map, sids, index)
  if (!slide) return null
  const analysis = analyzeDeck(source, map, sids)
  if (!analysis) return null

  const base = slide.range[0]
  const inSlide = map.elements.filter(
    (e) => e.range[0] >= slide.range[0] && e.range[1] <= slide.range[1],
  )
  const used = collectUsedIds(source, map)
  const idMap = new Map<string, string>()
  for (const entry of inSlide) {
    const startTag = source.slice(entry.startTag[0], entry.startTag[1])
    const attr = readStartTagAttrs(startTag).find((a) => a.name.toLowerCase() === 'id')
    if (!attr) continue
    const id = decodeAttrValue(attr.raw)
    if (!id || idMap.has(id)) continue
    let n = 2
    while (used.has(`${id}-${n}`)) n++
    const next = `${id}-${n}`
    used.add(next)
    idMap.set(id, next)
  }

  const replacements: Array<{ from: number; to: number; text: string }> = []
  const state = analysis.states[index]!
  const changes = hiddenChangesFor(analysis, state)
  for (const entry of inSlide) {
    const startTag = source.slice(entry.startTag[0], entry.startTag[1])
    const isSlide = entry.sid === slide.sid
    const nextTag = transformStartTag(startTag, {
      removeClasses: isSlide ? shownClassSet(analysis) : null,
      setAttrs: isSlide ? changes.setAttrs : undefined,
      display: isSlide ? changes.display : undefined,
      idMap,
    })
    if (nextTag !== startTag) {
      replacements.push({
        from: entry.startTag[0] - base,
        to: entry.startTag[1] - base,
        text: nextTag,
      })
    }
  }

  let copy = source.slice(slide.range[0], slide.range[1])
  replacements.sort((a, b) => b.from - a.from || b.to - a.to)
  for (const r of replacements) copy = copy.slice(0, r.from) + r.text + copy.slice(r.to)

  return [
    {
      op: 'insert_html',
      sid: slide.sid,
      position: 'after',
      html: insertionFor(source, slide, copy),
    },
  ]
}

/** a positive finite pixel size, or null when the caller gave none we can use */
function fontSizePx(value: number | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  return Math.round(value * 100) / 100
}

export function addSlideOps(
  source: string,
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  after: number,
  text: { title: string; body: string; titleSize?: number; bodySize?: number },
): HtmlOp[] | null {
  if (!sharedParent(map, sids)) return null
  const neighbour = slideEntry(map, sids, after)
  if (!neighbour || !neighbour.endTag) return null
  const analysis = analyzeDeck(source, map, sids)
  if (!analysis) return null
  const state = analysis.states[after]!

  const changes = hiddenChangesFor(analysis, state)
  const dropAttrs = new Set<string>(['id', ...NOTE_ATTRS])
  const setAttrs = new Map(changes.setAttrs)
  // a deck's own list reads data-title, so a copied one would show the old title twice
  if (readStartTagAttrs(state.startTag).some((a) => a.name.toLowerCase() === 'data-title')) {
    setAttrs.set('data-title', text.title)
  }
  const openTag = transformStartTag(state.startTag, {
    removeClasses: shownClassSet(analysis),
    dropAttrs,
    setAttrs,
    display: changes.display,
  })

  let heading: ElementEntry | null = null
  for (const e of map.elements) {
    if (e.sid === neighbour.sid) continue
    if (e.range[0] < neighbour.range[0] || e.range[1] > neighbour.range[1]) continue
    if (!/^h[1-3]$/.test(e.tag)) continue
    if (!heading || e.range[0] < heading.range[0]) heading = e
  }
  let headingHtml = ''
  if (heading) {
    const headingTag = source.slice(heading.startTag[0], heading.startTag[1])
    const cls = readStartTagAttrs(headingTag).find((a) => a.name.toLowerCase() === 'class')
    const clsAttr = cls ? ` class="${escapeAttrDouble(decodeAttrValue(cls.raw))}"` : ''
    headingHtml = `<${heading.tag}${clsAttr}>${escapeText(text.title)}</${heading.tag}>`
  } else {
    // decks without a heading still need a visible title; the caller sizes it for their canvas
    const titleSize = fontSizePx(text.titleSize)
    if (titleSize !== null) {
      headingHtml = `<h2 style="font-size: ${titleSize}px">${escapeText(text.title)}</h2>`
    }
  }
  const bodySize = fontSizePx(text.bodySize)
  const pStyle = bodySize !== null ? ` style="font-size: ${bodySize}px"` : ''
  const paragraph = `<p${pStyle}>${escapeText(text.body)}</p>`
  const closeTag = `</${neighbour.tag}>`

  const info = indentInfo(source, neighbour)
  const inner = source.slice(neighbour.inner[0], neighbour.inner[1])
  const multiline = info.ownLine && /\r?\n/.test(inner)
  // one wrapper keeps the title and body together in a space-between flex slide
  const children = headingHtml ? [headingHtml, paragraph] : [paragraph]
  let html: string
  if (multiline) {
    const match = /\r?\n([ \t]*)(?=<)/.exec(inner)
    const childIndent = match ? match[1]! : info.prefix + '  '
    const step =
      childIndent.startsWith(info.prefix) && childIndent.length > info.prefix.length
        ? childIndent.slice(info.prefix.length)
        : '  '
    const lineIndent = childIndent + step
    html =
      openTag +
      info.newline +
      childIndent +
      '<div>' +
      children.map((line) => info.newline + lineIndent + line).join('') +
      info.newline +
      childIndent +
      '</div>' +
      info.newline +
      info.prefix +
      closeTag
  } else {
    html = openTag + '<div>' + children.join('') + '</div>' + closeTag
  }
  const insert = info.ownLine ? info.newline + info.prefix + html : html
  return [{ op: 'insert_html', sid: neighbour.sid, position: 'after', html: insert }]
}

export function removeSlideOps(
  source: string,
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  index: number,
): HtmlOp[] | null {
  if (sids.length <= 1) return null
  if (!sharedParent(map, sids)) return null
  const slide = slideEntry(map, sids, index)
  if (!slide) return null
  const analysis = analyzeDeck(source, map, sids)
  if (!analysis) return null

  const ops: HtmlOp[] = [{ op: 'remove', sid: slide.sid }]
  if (analysis.index === index) {
    const targetIndex = index < sids.length - 1 ? index + 1 : index - 1
    const target = slideEntry(map, sids, targetIndex)
    if (!target) return null
    const state = analysis.states[targetIndex]!

    const missing = analysis.shownClasses.filter((name) => !state.classes.includes(name))
    if (missing.length > 0) {
      const value = [...state.classes, ...missing].join(' ')
      ops.push({ op: 'set_attr', sid: target.sid, name: 'class', value })
    }
    if (analysis.hidden.differs && state.hidden !== analysis.hidden.shownValue) {
      ops.push({
        op: 'set_attr',
        sid: target.sid,
        name: 'hidden',
        value: analysis.hidden.shownValue ? '' : null,
      })
    }
    if (analysis.ariaHidden.differs && state.ariaHidden !== analysis.ariaHidden.shownValue) {
      ops.push({
        op: 'set_attr',
        sid: target.sid,
        name: 'aria-hidden',
        value: analysis.ariaHidden.shownValue,
      })
    }
    if (analysis.display.differs && state.display !== analysis.display.shownValue) {
      ops.push({
        op: 'set_style',
        sid: target.sid,
        styles: { display: analysis.display.shownValue },
      })
    }
  }
  return ops
}

export function moveSlideOps(
  source: string,
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  from: number,
  to: number,
): HtmlOp[] | null {
  if (!sharedParent(map, sids)) return null
  if (!Number.isInteger(from) || !Number.isInteger(to)) return null
  if (from < 0 || from >= sids.length || to < 0 || to >= sids.length) return null
  if (from === to) return null
  const moving = slideEntry(map, sids, from)
  if (!moving) return null
  const ref = slideEntry(map, sids, to)
  if (!ref) return null
  return [
    {
      op: 'move',
      sid: moving.sid,
      position: from < to ? 'after' : 'before',
      ref_sid: ref.sid,
    },
  ]
}
