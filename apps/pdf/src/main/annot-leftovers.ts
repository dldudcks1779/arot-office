import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  PDFStream,
  PDFNumber,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib'
import type { RemovedAnnot } from './annot-delete'
import { annotsOf } from './annot-write'

/**
 * An annotation taken off its page stays in the file for as long as anything else points
 * at it: the /Parent of a popup that lies elsewhere on the page, the /IRT of a reply, a
 * structure-tree /OBJR. Saving "only what the document reaches" keeps it then, comment
 * text and all. This module cuts those references: for a permanent redaction
 * (`cutRemovedAnnotations`), and for the marks an ordinary save deletes or rewrites
 * (`settleRemovedAnnots`), where a rewrite points them at the new annotation instead.
 */

const N = (s: string) => PDFName.of(s)
/** Text of a structure element that describes what it holds */
const ELEMENT_TEXT = ['Alt', 'ActualText', 'E', 'T'] as const

function eachChild(object: PDFObject, visit: (value: PDFObject) => void): void {
  if (object instanceof PDFStream) for (const [, v] of object.dict.entries()) visit(v)
  else if (object instanceof PDFDict) for (const [, v] of object.entries()) visit(v)
  else if (object instanceof PDFArray) for (const v of object.asArray()) visit(v)
}

/** Every dictionary and array in the file, nested direct ones included */
function* containers(ctx: PDFContext): Generator<PDFDict | PDFArray> {
  const stack: PDFObject[] = ctx.enumerateIndirectObjects().map(([, object]) => object)
  while (stack.length > 0) {
    const object = stack.pop()!
    if (object instanceof PDFStream) yield object.dict
    else if (object instanceof PDFDict || object instanceof PDFArray) yield object
    else continue
    eachChild(object, (v) => {
      if (!(v instanceof PDFRef)) stack.push(v)
    })
  }
}

/** Whether a dictionary is part of a removed annotation */
type Belongs = (dict: PDFDict, isRemoved: (v: PDFObject | undefined) => boolean) => boolean

/** The popup of a removed annotation, or an answer to it: both go with it. */
function belongsTo(dict: PDFDict, isRemoved: (v: PDFObject | undefined) => boolean): boolean {
  const subtype = dict.lookup(N('Subtype'))
  if (subtype === N('Popup')) return isRemoved(dict.get(N('Parent')))
  if (subtype === N('Widget') || !isRemoved(dict.get(N('IRT')))) return false
  // /RT /Group ties separate marks together. The others are marks of their own.
  return dict.lookup(N('RT')) !== N('Group')
}

/**
 * Take out what still leads to annotations removed earlier, along with their popups and
 * the replies to them. `removed` holds object numbers, which PDFium keeps when it saves.
 *
 * Returns null when none of them is left in the file; the bytes need no change then. The
 * result can still hold objects only the removed annotations used, such as appearance
 * streams, so the caller must save it once more keeping only what the document reaches.
 */
export async function cutRemovedAnnotations(
  bytes: Uint8Array,
  removed: ReadonlySet<number>,
): Promise<Uint8Array | null> {
  if (removed.size === 0) return null
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const ctx = doc.context
  const present = () => ctx.enumerateIndirectObjects()
  if (!present().some(([ref]) => removed.has(ref.objectNumber))) return null

  const gone = new Set(removed)
  const isGone = goneTest(gone)
  // a reply can have a popup and replies of its own
  for (let grew = true; grew;) {
    grew = false
    for (const [ref, object] of present()) {
      if (gone.has(ref.objectNumber) || !(object instanceof PDFDict)) continue
      if (!belongsTo(object, isGone)) continue
      gone.add(ref.objectNumber)
      grew = true
    }
  }

  for (const holder of cutReferences(ctx, gone, belongsTo)) {
    ELEMENT_TEXT.forEach((key) => holder.delete(N(key)))
  }

  for (const holder of containers(ctx)) {
    let left = false
    eachChild(holder, (v) => (left ||= isGone(v)))
    if (left) throw new Error('an annotation under the redaction could not be removed completely')
  }
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false })
}

const goneTest = (gone: ReadonlySet<number>) => (v: PDFObject | undefined) =>
  v instanceof PDFRef && gone.has(v.objectNumber)

/**
 * Delete the objects numbered in `gone` and every entry that leads to them: a reference, a
 * structure tree's object reference, and a dictionary `belongs` counts as part of them.
 * Returns the structure elements that held one of them in /K.
 */
function cutReferences(ctx: PDFContext, gone: ReadonlySet<number>, belongs: Belongs): PDFDict[] {
  const isGone = goneTest(gone)
  const leadsThere = (v: PDFObject): boolean => {
    if (isGone(v)) return true
    const target = v instanceof PDFRef ? ctx.lookup(v) : v
    return target instanceof PDFDict && (isGone(target.get(N('Obj'))) || belongs(target, isGone))
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (gone.has(ref.objectNumber)) ctx.delete(ref)
  }
  // the list is taken before anything is cut: an entry is judged by the /Obj it still has
  const all = [...containers(ctx)]
  const cuts: (() => void)[] = []
  const elements: PDFDict[] = []
  for (const holder of all) {
    if (holder instanceof PDFArray) {
      const items = holder.asArray()
      for (let i = items.length - 1; i >= 0; i--) {
        if (leadsThere(items[i]!)) cuts.push(() => holder.remove(i))
      }
      continue
    }
    for (const [key, value] of holder.entries()) {
      if (leadsThere(value)) cuts.push(() => holder.delete(key))
    }
    const kids = holder.get(N('K'))
    const list = kids instanceof PDFRef ? ctx.lookup(kids) : kids
    const held =
      kids !== undefined &&
      (leadsThere(kids) || (list instanceof PDFArray && list.asArray().some(leadsThere)))
    if (held) elements.push(holder)
  }
  for (const cut of cuts) cut()
  return elements
}

/** Kinds whose deletes keep the bytes they always had (tests/save-baseline.test.ts) */
const LEFT_AS_BEFORE: ReadonlySet<RemovedAnnot['subtype']> = new Set([
  'highlight',
  'underline',
  'squiggly',
  'strikeout',
  'note',
])

const OBJ_HEAD = [...' 0 obj'].map((char) => char.charCodeAt(0))
/** By the byte under the end of OBJ_HEAD: how far it can move before it could match again */
const OBJ_SKIP = new Uint8Array(256).fill(OBJ_HEAD.length)
OBJ_HEAD.slice(0, -1).forEach((byte, i) => (OBJ_SKIP[byte] = OBJ_HEAD.length - 1 - i))

/**
 * Which of the `wanted` object numbers the file defines, in one pass however many are asked.
 * For PDFium's output only: it writes every object plainly as "N 0 obj", those that came in
 * an object stream too. The phone's Buffer stand-in searches byte by byte, hence the skips.
 */
function definedIn(bytes: Uint8Array, wanted: ReadonlySet<number>): Set<number> {
  const found = new Set<number>()
  const last = OBJ_HEAD.length - 1
  for (let end = last; end < bytes.length; end += OBJ_SKIP[bytes[end]!]!) {
    let back = last
    while (back >= 0 && bytes[end - last + back] === OBJ_HEAD[back]) back--
    if (back >= 0) continue
    // the whole number before it: "112 0 obj" is not object 12
    let objNum = 0
    for (let i = end - last - 1, unit = 1; i >= 0; i--, unit *= 10) {
      const digit = bytes[i]! - 0x30
      if (digit < 0 || digit > 9) break
      objNum += digit * unit
    }
    if (wanted.has(objNum)) found.add(objNum)
  }
  return found
}

/**
 * The removed annotations of which PDFium's save kept something: it writes only what the
 * document reaches, so a removed annotation still in there has something pointing at it.
 * Asking the bytes costs no parse, and most files answer none.
 */
export function removedAnnotsLeftIn(
  bytes: Uint8Array,
  removed: readonly RemovedAnnot[],
): RemovedAnnot[] {
  const asked = removed.filter((r) => !LEFT_AS_BEFORE.has(r.subtype))
  const numbers = new Set(asked.flatMap((r) => [r.objNum, r.popupNum]).filter((n) => n > 0))
  if (numbers.size === 0) return []
  const left = definedIn(bytes, numbers)
  return asked.filter((r) => left.has(r.objNum) || left.has(r.popupNum))
}

/** Only the popup: an ordinary delete keeps the answers of other people (spec S13). */
const popupOf: Belongs = (dict, isRemoved) =>
  dict.lookup(N('Subtype')) === N('Popup') && isRemoved(dict.get(N('Parent')))

/**
 * Finish deletes and rewrites whose old annotation is still in the file, once the new
 * annotations are written. `replacements` holds the new annotation of each rewrite key.
 *
 * - Rewritten: the popup, the structure tree and whatever else pointed at the old
 *   annotation points at the new one, which takes over /Popup and /StructParent.
 * - Deleted: its popup goes with it, its place in the structure tree is cleared, and an
 *   answer to it stays as a comment of its own.
 *
 * What only the old annotations used (their appearance, with its text) goes too.
 */
export function settleRemovedAnnots(
  doc: PDFDocument,
  removed: readonly RemovedAnnot[],
  replacements: ReadonlyMap<string, PDFRef>,
): void {
  const ctx = doc.context
  const dictAt = (objNum: number): PDFDict | undefined => {
    const found = objNum > 0 ? ctx.lookup(PDFRef.of(objNum)) : undefined
    return found instanceof PDFDict ? found : undefined
  }
  // an object number can only be trusted while nothing on a page answers to it
  const listed = new Set<number>()
  for (const page of doc.getPages()) {
    for (const entry of annotsOf(page)?.asArray() ?? []) {
      if (entry instanceof PDFRef) listed.add(entry.objectNumber)
    }
  }

  const gone = new Set<number>()
  const moved = new Map<number, PDFRef>()
  const leftOver: PDFDict[] = []
  const structParents: number[] = []
  for (const { objNum, popupNum, subtype, replaceKey } of removed) {
    const old = listed.has(objNum) ? undefined : dictAt(objNum)
    const name = old?.lookup(N('Subtype'))
    const isOld = name instanceof PDFName && name.decodeText().toLowerCase() === subtype
    const popup = dictAt(popupNum)
    const parent = popup?.get(N('Parent'))
    const isPopup =
      popup?.lookup(N('Subtype')) === N('Popup') &&
      (parent === undefined || (parent instanceof PDFRef && parent.objectNumber === objNum))
    const next = replaceKey === undefined ? undefined : replacements.get(replaceKey)
    const nextDict = next && ctx.lookup(next)
    if (old && isOld) {
      leftOver.push(old)
      const structParent = old.lookup(N('StructParent'))
      if (next && nextDict instanceof PDFDict) {
        moved.set(objNum, next)
        if (structParent instanceof PDFNumber && !nextDict.has(N('StructParent')))
          nextDict.set(N('StructParent'), structParent)
      } else {
        gone.add(objNum)
        if (structParent instanceof PDFNumber) structParents.push(structParent.asNumber())
      }
    }
    if (!popup || !isPopup) continue
    if (next && nextDict instanceof PDFDict) {
      popup.set(N('Parent'), next)
      if (!nextDict.has(N('Popup'))) nextDict.set(N('Popup'), PDFRef.of(popupNum))
    } else {
      gone.add(popupNum)
      leftOver.push(popup)
    }
  }
  if (leftOver.length === 0) return

  repoint(ctx, moved)
  if (gone.size > 0) {
    for (const [ref, object] of ctx.enumerateIndirectObjects()) {
      if (object instanceof PDFDict && popupOf(object, goneTest(gone))) gone.add(ref.objectNumber)
    }
    for (const holder of containers(ctx)) {
      if (holder instanceof PDFDict && goneTest(gone)(holder.get(N('IRT')))) holder.delete(N('RT'))
    }
    for (const element of cutReferences(ctx, gone, popupOf)) {
      // an element can hold page text beside the annotation, which its words still describe
      if (hasKids(element)) continue
      ELEMENT_TEXT.forEach((key) => element.delete(N(key)))
    }
    for (const key of structParents) dropEmptyParent(doc, key)
  }
  dropUnreached(ctx, leftOver)
}

/** Point every reference to a rewritten annotation at the new one and delete the old. */
function repoint(ctx: PDFContext, moved: ReadonlyMap<number, PDFRef>): void {
  if (moved.size === 0) return
  const to = (v: PDFObject) => (v instanceof PDFRef ? moved.get(v.objectNumber) : undefined)
  for (const objNum of moved.keys()) ctx.delete(PDFRef.of(objNum))
  for (const holder of containers(ctx)) {
    if (holder instanceof PDFArray) {
      holder.asArray().forEach((v, i) => {
        const next = to(v)
        if (next) holder.set(i, next)
      })
      continue
    }
    for (const [key, value] of holder.entries()) {
      const next = to(value)
      if (next) holder.set(key, next)
    }
  }
}

function hasKids(element: PDFDict): boolean {
  const kids = element.lookup(N('K'))
  return kids instanceof PDFArray ? kids.size() > 0 : kids !== undefined
}

/** Drop the parent-tree entry `key` when the element it names holds nothing any more. */
function dropEmptyParent(doc: PDFDocument, key: number): void {
  const root = doc.catalog.lookup(N('StructTreeRoot'))
  const seen = new Set<PDFObject>()
  const visit = (node: PDFObject | undefined): void => {
    if (!(node instanceof PDFDict) || seen.has(node)) return
    seen.add(node)
    const nums = node.lookup(N('Nums'))
    if (nums instanceof PDFArray) {
      for (let i = nums.size() - 2; i >= 0; i -= 2) {
        const number = nums.lookup(i)
        const element = nums.lookup(i + 1)
        if (!(number instanceof PDFNumber) || number.asNumber() !== key) continue
        if (!(element instanceof PDFDict) || hasKids(element)) continue
        nums.remove(i + 1)
        nums.remove(i)
      }
    }
    const kids = node.lookup(N('Kids'))
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) visit(kids.lookup(i))
  }
  if (root instanceof PDFDict) visit(root.lookup(N('ParentTree')))
}

/** Entries of an annotation that lead to other parts of the document, not to its own */
const LINKS_OUT = new Set(['P', 'Parent', 'Popup', 'IRT', 'A', 'AA', 'Dest', 'OC'])

/** Delete what the removed dictionaries used and the document no longer reaches. */
function dropUnreached(ctx: PDFContext, removed: readonly PDFDict[]): void {
  const walk = (start: PDFObject[], found: Map<string, PDFRef>) => {
    while (start.length > 0) {
      const object = start.pop()!
      if (!(object instanceof PDFRef)) {
        eachChild(object, (v) => start.push(v))
        continue
      }
      if (found.has(object.tag)) continue
      found.set(object.tag, object)
      const target = ctx.lookup(object)
      if (target) eachChild(target, (v) => start.push(v))
    }
    return found
  }
  const own = removed.flatMap((dict) =>
    dict
      .entries()
      .filter(([key]) => !LINKS_OUT.has(key.decodeText()))
      .map(([, value]) => value),
  )
  const used = walk(own, new Map())
  if (used.size === 0) return
  const { Root, Info, Encrypt } = ctx.trailerInfo
  const reached = walk(
    [Root, Info, Encrypt].filter((v): v is PDFObject => v !== undefined),
    new Map(),
  )
  for (const [tag, ref] of used) if (!reached.has(tag)) ctx.delete(ref)
}
