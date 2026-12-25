// Element editing of the HTML editor (spec 5.4): what "edit text" offers for the selected
// element, the desktop ops it compiles to, the structural elements that cannot be removed, and
// how a selection is found again after the source changes. Every edit is a desktop op compiled
// by the desktop `compileOps` into one patch set; nothing here applies anything.
import { defaultTreeAdapter, html as parse5Html, parseFragment } from 'parse5'
import { moveTarget } from '../../../../../html/src/renderer/document/move-target'
import {
  compileOps,
  type CompiledOps,
  type HtmlOp,
} from '../../../../../html/src/renderer/document/ops'
import {
  ancestorsOf,
  elementCovering,
  type ElementEntry,
  type ParseMap,
} from '../../../../../html/src/renderer/document/parse-map'
import type { Patch } from '../../../../../html/src/renderer/document/patch'

/** The document's frame: never removed from the phone (spec 5.4). */
export const STRUCTURAL_TAGS: ReadonlySet<string> = new Set(['html', 'head', 'body'])

/** Subtrees treated as a single atomic unit (matches desktop `inspector.js` `ATOMIC`). */
export const ATOMIC_TAGS: ReadonlySet<string> = new Set([
  'svg',
  'canvas',
  'iframe',
  'video',
  'audio',
  'object',
  'embed',
  'math',
])

/** Elements without content of their own (the desktop ops refuse text on them). */
const VOID_TAGS: ReadonlySet<string> = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])

/**
 * Elements whose content is raw text (code, styles, fallbacks): escaping typed text into them
 * would change what they mean, so they are edited in the source.
 */
const RAW_TEXT_TAGS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'template',
  'iframe',
  'noembed',
  'noframes',
  'noscript',
  'xmp',
  'plaintext',
])

/** One direct text node of the element offered for editing. */
export interface HtmlTextPart {
  /** Index into the element's text nodes (`set_text_node`'s index). */
  readonly index: number
  /** The text as the reader sees it (character references decoded). */
  readonly value: string
}

/** What "edit text" offers for one element. */
export type HtmlTextEditPlan =
  /** Text only: one field, `set_text` over the whole content. */
  | { readonly kind: 'text'; readonly sid: number; readonly value: string }
  /** Mixed content: one field per direct text node that is not blank, `set_text_node`. */
  | { readonly kind: 'nodes'; readonly sid: number; readonly parts: readonly HtmlTextPart[] }
  /** Nothing to edit as text: the source view. */
  | { readonly kind: 'source'; readonly sid: number }

const RCDATA_CONTEXT = {
  textarea: defaultTreeAdapter.createElement('textarea', parse5Html.NS.HTML, []),
  title: defaultTreeAdapter.createElement('title', parse5Html.NS.HTML, []),
}

/**
 * The text a raw text node reads as: its character references decoded the way the HTML parser
 * decodes them. Parsed as the content of a `<textarea>` (or `<title>` for a title), so markup
 * characters stay text; a text node of the source never closes either element.
 */
export function decodeTextNode(raw: string, ownerTag: string): string {
  const context = ownerTag === 'title' ? RCDATA_CONTEXT.title : RCDATA_CONTEXT.textarea
  const fragment = parseFragment(context, raw, {})
  let out = ''
  for (const node of fragment.childNodes) {
    if ('value' in node) out += node.value
  }
  return out
}

/** Markup that cannot be inside one text node of normal content: a tag, end tag or comment. */
const MARKUP_IN_TEXT = /<[a-zA-Z/!?]/

/**
 * The source range really is one text node and nothing else. The parser's location of a text
 * node can stretch over markup it skipped (the whitespace after `</body>` is located across the
 * `</body>` and `</html>` tags): writing over such a range would delete those tags.
 */
function isPlainTextRange(raw: string, ownerTag: string): boolean {
  if (ownerTag === 'title' || ownerTag === 'textarea') {
    return !new RegExp(`</${ownerTag}`, 'i').test(raw)
  }
  return !MARKUP_IN_TEXT.test(raw)
}

function hasChildElement(map: ParseMap, sid: number): boolean {
  return map.elements.some((entry) => entry.parentSid === sid)
}

/** The text nodes cover the whole content, with nothing else (comments, child elements) in it. */
function contentIsTextOnly(entry: ElementEntry): boolean {
  let cursor = entry.inner[0]
  for (const [from, to] of entry.textNodes) {
    if (from !== cursor) return false
    cursor = to
  }
  return cursor === entry.inner[1]
}

/** What "edit text" offers for the element `sid` of `map` (built from `source`). */
export function planTextEdit(source: string, map: ParseMap, sid: number): HtmlTextEditPlan | null {
  const entry = map.bySid.get(sid)
  if (!entry) return null
  if (VOID_TAGS.has(entry.tag) || RAW_TEXT_TAGS.has(entry.tag) || !entry.endTag) {
    return { kind: 'source', sid }
  }
  if (!hasChildElement(map, sid) && contentIsTextOnly(entry)) {
    const raw = source.slice(entry.inner[0], entry.inner[1])
    if (!isPlainTextRange(raw, entry.tag)) return { kind: 'source', sid }
    return { kind: 'text', sid, value: decodeTextNode(raw, entry.tag) }
  }
  const parts: HtmlTextPart[] = []
  entry.textNodes.forEach(([from, to], index) => {
    const raw = source.slice(from, to)
    if (!isPlainTextRange(raw, entry.tag)) return
    const value = decodeTextNode(raw, entry.tag)
    // the layout whitespace between child elements is not text anyone reads
    if (value.trim() !== '') parts.push({ index, value })
  })
  if (parts.length === 0) return { kind: 'source', sid }
  return { kind: 'nodes', sid, parts }
}

/**
 * The ops for the edited fields of `plan`: only fields that changed. `values` has one entry per
 * field (one for `text`, one per part for `nodes`).
 */
export function textEditOps(plan: HtmlTextEditPlan, values: readonly string[]): HtmlOp[] {
  if (plan.kind === 'text') {
    const text = values[0] ?? plan.value
    return text === plan.value ? [] : [{ op: 'set_text', sid: plan.sid, text }]
  }
  if (plan.kind === 'nodes') {
    const ops: HtmlOp[] = []
    plan.parts.forEach((part, i) => {
      const text = values[i] ?? part.value
      if (text !== part.value) {
        ops.push({ op: 'set_text_node', sid: plan.sid, index: part.index, text })
      }
    })
    return ops
  }
  return []
}

export type RemoveElementResult =
  | { readonly ok: true; readonly compiled: CompiledOps }
  | { readonly ok: false; readonly reason: 'structural' | 'missing' }

/** `remove` for the element `sid`; the document's `<html>`, `<head>` and `<body>` are refused. */
export function compileRemove(source: string, map: ParseMap, sid: number): RemoveElementResult {
  const entry = map.bySid.get(sid)
  if (!entry) return { ok: false, reason: 'missing' }
  if (STRUCTURAL_TAGS.has(entry.tag)) return { ok: false, reason: 'structural' }
  return { ok: true, compiled: compileOps(source, map, [{ op: 'remove', sid }]) }
}

// ---- the selection across source changes ----

/** The selected element, held by where its start tag begins in the current source. */
export interface HtmlSelection {
  /** Source offset of the element's start tag. */
  readonly start: number
  readonly tag: string
  /** Its element id in the map of the current version; null until looked up again. */
  readonly sid: number | null
}

/**
 * Where `offset` (the start of an element) is after `patches` (sorted, not overlapping, against
 * the text the offset is in). null: a patch replaced the element's start, so it is gone.
 * An insertion exactly at the offset goes before the element.
 */
export function mapOffsetThroughPatches(offset: number, patches: readonly Patch[]): number | null {
  const sorted = [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
  let shift = 0
  for (const patch of sorted) {
    if (patch.from > offset) break
    if (patch.from === patch.to) {
      shift += patch.text.length
      continue
    }
    if (patch.to > offset) return null
    shift += patch.text.length - (patch.to - patch.from)
  }
  return offset + shift
}

/**
 * The one patch that turns `before` into `after`: the common start and end are kept. Used where
 * no patch set describes the change (undo, redo, a whole-source replace).
 */
export function diffAsPatch(before: string, after: string): Patch {
  const max = Math.min(before.length, after.length)
  let head = 0
  while (head < max && before.charCodeAt(head) === after.charCodeAt(head)) head++
  let tail = 0
  while (
    tail < max - head &&
    before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
  ) {
    tail++
  }
  return { from: head, to: before.length - tail, text: after.slice(head, after.length - tail) }
}

/** The element of `map` that starts at `selection.start` with the same tag; null when none does. */
export function findSelectedEntry(map: ParseMap, selection: HtmlSelection): ElementEntry | null {
  for (const entry of map.elements) {
    if (entry.startTag[0] === selection.start) return entry.tag === selection.tag ? entry : null
    if (entry.startTag[0] > selection.start) return null
  }
  return null
}

// ---- V6 element operations: duplicate, move, style, attribute, breadcrumb ----

export type ElementOpResult =
  | { readonly ok: true; readonly compiled: CompiledOps }
  | { readonly ok: false; readonly reason: 'structural' | 'missing' | 'boundary' | 'invalid' }

function nonStructuralEntry(
  map: ParseMap,
  sid: number,
):
  | { readonly ok: true; readonly entry: ElementEntry }
  | { readonly ok: false; readonly reason: 'structural' | 'missing' | 'invalid' } {
  const entry = map.bySid.get(sid)
  if (!entry) return { ok: false, reason: 'missing' }
  if (STRUCTURAL_TAGS.has(entry.tag)) return { ok: false, reason: 'structural' }
  if (ancestorsOf(map, sid).some((ancestor) => ATOMIC_TAGS.has(ancestor.tag.toLowerCase()))) {
    return { ok: false, reason: 'invalid' }
  }
  return { ok: true, entry }
}

/** Duplicates the element immediately after itself using the same `insert_html` op as the desktop. */
export function compileDuplicate(source: string, map: ParseMap, sid: number): ElementOpResult {
  const found = nonStructuralEntry(map, sid)
  if (!found.ok) return found
  const copy = `\n${source.slice(found.entry.range[0], found.entry.range[1])}`
  return {
    ok: true,
    compiled: compileOps(source, map, [
      { op: 'insert_html', sid: found.entry.sid, position: 'after', html: copy },
    ]),
  }
}

/** Whether moving `sid` one step up (-1) or down (+1) has a valid desktop move target. */
export function canMoveStep(map: ParseMap, sid: number, dir: -1 | 1): boolean {
  const found = nonStructuralEntry(map, sid)
  if (!found.ok) return false
  return moveTarget(map, found.entry.sid, dir) !== null
}

/** Moves the element one step up (-1) or down (+1) using the desktop `moveTarget` rules. */
export function compileMoveStep(
  source: string,
  map: ParseMap,
  sid: number,
  dir: -1 | 1,
): ElementOpResult {
  const found = nonStructuralEntry(map, sid)
  if (!found.ok) return found
  const target = moveTarget(map, found.entry.sid, dir)
  if (!target) return { ok: false, reason: 'boundary' }
  return {
    ok: true,
    compiled: compileOps(source, map, [{ op: 'move', sid: found.entry.sid, ...target }]),
  }
}

/** Moves `sid` before or after `refSid` (drag-and-drop), refusing self, descendant or structural targets. */
export function compileMoveTo(
  source: string,
  map: ParseMap,
  sid: number,
  position: 'before' | 'after',
  refSid: number,
): ElementOpResult {
  const src = nonStructuralEntry(map, sid)
  if (!src.ok) return src
  const ref = nonStructuralEntry(map, refSid)
  if (!ref.ok) return ref
  if (
    src.entry.sid === ref.entry.sid ||
    (src.entry.range[0] <= ref.entry.range[0] && src.entry.range[1] >= ref.entry.range[1])
  ) {
    return { ok: false, reason: 'invalid' }
  }
  const compiled = compileOps(source, map, [
    { op: 'move', sid: src.entry.sid, position, ref_sid: ref.entry.sid },
  ])
  if (compiled.errors.length > 0) return { ok: false, reason: 'invalid' }
  return { ok: true, compiled }
}

/** Compiles one `set_style` op for the selected element. */
export function compileStyleEdit(
  source: string,
  map: ParseMap,
  sid: number,
  styles: Record<string, string | null>,
): ElementOpResult {
  const found = nonStructuralEntry(map, sid)
  if (!found.ok) return found
  if (Object.keys(styles).length === 0) return { ok: false, reason: 'invalid' }
  return {
    ok: true,
    compiled: compileOps(source, map, [{ op: 'set_style', sid: found.entry.sid, styles }]),
  }
}

/** Compiles one `set_attr` op for the selected element (for example `<img alt>`). */
export function compileAttrEdit(
  source: string,
  map: ParseMap,
  sid: number,
  name: string,
  value: string | null,
): ElementOpResult {
  const found = nonStructuralEntry(map, sid)
  if (!found.ok) return found
  return {
    ok: true,
    compiled: compileOps(source, map, [{ op: 'set_attr', sid: found.entry.sid, name, value }]),
  }
}

/**
 * Decoded attribute value from the element's start tag in `source`, or null when absent.
 * Used to mirror source `style` / `alt` edits onto the live frame element without reloading.
 */
export function extractStartTagAttr(
  source: string,
  entry: ElementEntry,
  attrName: string,
): string | null {
  const startTag = source.slice(entry.startTag[0], entry.startTag[1])
  const fragment = parseFragment(startTag, {})
  const first = fragment.childNodes.find(
    (node): node is typeof node & { attrs: Array<{ name: string; value: string }> } =>
      'attrs' in node && Array.isArray((node as { attrs?: unknown }).attrs),
  )
  if (!first) return null
  const needle = attrName.toLowerCase()
  const found = first.attrs.find((attr) => attr.name.toLowerCase() === needle)
  return found ? found.value : null
}

/**
 * Finds the newly inserted or moved element in `nextSource` / `nextMap` after applying `patches`.
 * Mirrors the desktop `runManual` relocation lookup: locate the widest non-empty patch in
 * post-patch coordinates, trim its leading/trailing whitespace and ask `elementCovering`.
 */
export function findInsertedEntry(
  nextSource: string,
  nextMap: ParseMap,
  patches: readonly Patch[],
): ElementEntry | null {
  const sorted = [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
  let delta = 0
  let best: [number, number] | null = null
  for (const patch of sorted) {
    const start = patch.from + delta
    const end = start + patch.text.length
    delta += patch.text.length - (patch.to - patch.from)
    if (patch.text.length > 0 && (!best || end - start > best[1] - best[0])) {
      best = [start, end]
    }
  }
  if (!best) return null
  let [from, to] = best
  while (from < to && /\s/.test(nextSource[from]!)) from += 1
  while (to > from && /\s/.test(nextSource[to - 1]!)) to -= 1
  if (from >= to) return null
  const found = elementCovering(nextMap, from, to)
  return found && !STRUCTURAL_TAGS.has(found.tag) ? found : null
}

/** Maximum id length shown in a breadcrumb chip (matches desktop Breadcrumb). */
const MAX_CRUMB_ID_CHARS = 48

/** Formats one element chip label (`tag#id.cls1.cls2`), matching the desktop Breadcrumb. */
export function elementBreadcrumbLabel(source: string, entry: ElementEntry): string {
  const startTag = source.slice(entry.startTag[0], entry.startTag[1])
  const rawId = /\sid\s*=\s*["']([^"']+)["']/i.exec(startTag)?.[1]
  const id =
    rawId && rawId.length > MAX_CRUMB_ID_CHARS ? `${rawId.slice(0, MAX_CRUMB_ID_CHARS)}…` : rawId
  const cls = /\sclass\s*=\s*["']([^"']+)["']/i.exec(startTag)?.[1]
  return (
    entry.tag +
    (id ? `#${id}` : '') +
    (cls ? `.${cls.trim().split(/\s+/).slice(0, 2).join('.')}` : '')
  )
}

/** Ancestor chain down to `sid` (excluding `html`, `head`, `body`), matching the desktop Breadcrumb. */
export function elementAncestors(map: ParseMap, sid: number): readonly ElementEntry[] {
  const current = map.bySid.get(sid)
  if (!current || STRUCTURAL_TAGS.has(current.tag)) return []
  return [...ancestorsOf(map, sid).filter((e) => !STRUCTURAL_TAGS.has(e.tag)), current]
}
