/**
 * Document-level residual scrub for the masking copy.
 *
 * `redactPdf` (redaction.ts) erases page content with PDFium. Everything the
 * document says *about itself* survives that pass — /Info, XMP, bookmarks,
 * attachments, layer names, page labels, the structure tree, JavaScript — so it
 * is erased here, before redaction, as whole keys and whole structures.
 * Annotations are the one exception: they are erased field by field by
 * `scrubAnnotations` so a note that merely mentions the author keeps its body.
 *
 * `verifyNoResiduals` proves the finished file is clean four independent ways:
 * raw bytes, hexadecimal strings decoded as UTF-16BE, every stream inflated, and
 * the file re-read (PDFium text extraction plus /Info, outline titles and
 * annotation fields). It deliberately fails closed: if a method cannot run, the
 * file is not called clean.
 */
import { inflateRawSync, inflateSync } from 'node:zlib'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib'
import { readPdfText } from './read-text'

/** How many of each kind were removed by `scrubPdfResiduals`. */
export interface ResidualCounts {
  /** entries removed with the whole /Info dictionary (every key it held) */
  info: number
  /** XMP metadata streams removed (0 or 1) */
  xmp: number
  /** outline items removed (every item, not just the top level) */
  outlines: number
  /** embedded-file entries removed (Names/EmbeddedFiles and /AF, deduplicated) */
  attachments: number
  /** optional-content groups whose layer name removed */
  layers: number
  /** page-label ranges removed */
  pageLabels: number
  /** structure-tree elements removed, counting the /StructTreeRoot itself */
  structTree: number
  /** JavaScript actions removed from /OpenAction, /AA and Names/JavaScript */
  javascript: number
}

export interface ScrubResidualsResult {
  bytes: Uint8Array
  counts: ResidualCounts
}

/** Raw (byte), hexadecimal-string and inflated-stream matches of `values`. */
export interface ByteResiduals {
  raw: string[]
  hex: string[]
  streams: string[]
}

export interface ResidualVerify {
  clean: boolean
  found: string[]
}

const LOAD_OPTIONS = { updateMetadata: false, throwOnInvalidObject: false } as const
const SAVE_OPTIONS = {
  useObjectStreams: false,
  updateFieldAppearances: false,
  addDefaultPage: false,
} as const

const ANNOTATION_TEXT_KEYS = ['T', 'Contents', 'M'] as const

// Whitespace and the hyphen/dash/zero-width family that survives between the
// characters of a value once it has been re-typed, wrapped or line-broken.
const SEPARATORS = '-‐‑‒–—―−\u00ad\u200b\u200c\u200d\ufeff'

const name = (value: string): PDFName => PDFName.of(value)

function byteView(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

/**
 * Resolve a reference without asserting a type. `lookupMaybe` throws when the
 * object is of another type, which is exactly the case a scrubber meets all the
 * time (a /Names value that is a dictionary, an /AF that is a single spec).
 */
function resolveObject(ctx: PDFContext, object: PDFObject | undefined): PDFObject | undefined {
  let current = object
  for (let depth = 0; depth < 4 && current instanceof PDFRef; depth++) {
    current = ctx.lookup(current)
  }
  return current
}

function dictOf(ctx: PDFContext, object: PDFObject | undefined): PDFDict | undefined {
  const resolved = resolveObject(ctx, object)
  return resolved instanceof PDFDict ? resolved : undefined
}

function arrayOf(ctx: PDFContext, object: PDFObject | undefined): PDFArray | undefined {
  const resolved = resolveObject(ctx, object)
  return resolved instanceof PDFArray ? resolved : undefined
}

function textOf(object: PDFObject | undefined): string {
  if (object instanceof PDFString || object instanceof PDFHexString) return object.decodeText()
  if (object instanceof PDFName) return object.decodeText()
  return ''
}

function isNameCharacter(byte: number): boolean {
  return (
    (byte >= 0x30 && byte <= 0x39) ||
    (byte >= 0x41 && byte <= 0x5a) ||
    (byte >= 0x61 && byte <= 0x7a)
  )
}

// ---------------------------------------------------------------------------
// Value matching
// ---------------------------------------------------------------------------

interface ValueMatcher {
  /** the value as the caller gave it, returned from verifyNoResiduals */
  value: string
  /** the value with surrounding space trimmed, matched against document text */
  needle: string
  /** the needle with separators removed, matched against squashed document text */
  compact: string
}

function isSeparator(character: string): boolean {
  return /\s/.test(character) || SEPARATORS.includes(character)
}

/** Drop whitespace and hyphen-like characters: "010-1234" and "010 1234" agree. */
function compactOf(value: string): string {
  let compact = ''
  for (const character of value) if (!isSeparator(character)) compact += character
  return compact
}

function matcherOf(value: string): ValueMatcher {
  const needle = value.trim()
  return { value, needle, compact: compactOf(needle) }
}

/**
 * Whether a value may be compared with its separators removed. Not for a few digits:
 * `3-2-15` squashed is `3215`, which any file holds by chance in an offset or a length.
 */
const squashes = (compact: string): boolean => compact.length >= 3 && !/^\d{1,6}$/.test(compact)

function matchersOf(values: readonly string[]): ValueMatcher[] {
  const seen = new Set<string>()
  const matchers: ValueMatcher[] = []
  for (const value of values) {
    if (typeof value !== 'string') continue
    const needle = value.trim()
    if (!needle || seen.has(needle)) continue
    seen.add(needle)
    matchers.push(matcherOf(value))
  }
  return matchers
}

function scanText(text: string, matchers: readonly ValueMatcher[], found: Set<string>): void {
  if (!text) return
  let squashed: string | undefined
  for (const matcher of matchers) {
    if (found.has(matcher.value)) continue
    if (text.includes(matcher.needle)) {
      found.add(matcher.value)
      continue
    }
    // The value may have been re-typed with spaces or hyphens between its
    // characters (a phone number, a resident number), or the caller may have
    // supplied those separators and the document may not have them. Compare
    // both sides with the separators removed.
    if (!squashes(matcher.compact)) continue
    squashed ??= compactOf(text)
    if (squashed.includes(matcher.compact)) found.add(matcher.value)
  }
}

/**
 * Every place `value` stands in `text`, by the same rules `scanText` uses to say it is
 * there at all: the exact text, or (see `squashes`) with whitespace and hyphens
 * ignored. Offsets are into `text`.
 */
export function matchOffsets(text: string, value: string): { start: number; end: number }[] {
  const { needle, compact } = matcherOf(value)
  const places: { start: number; end: number }[] = []
  if (!needle) return places
  if (!squashes(compact)) {
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length))
      places.push({ start: at, end: at + needle.length })
    return places
  }
  let squashed = ''
  const origin: number[] = []
  for (let index = 0; index < text.length; index++) {
    const character = text[index]!
    if (isSeparator(character)) continue
    squashed += character
    origin.push(index)
  }
  for (
    let at = squashed.indexOf(compact);
    at !== -1;
    at = squashed.indexOf(compact, at + compact.length)
  )
    places.push({ start: origin[at]!, end: origin[at + compact.length - 1]! + 1 })
  return places
}

/** `<0042...>` decode: UTF-16BE is the shape that defeats an ASCII-only scan. */
function decodeHexToken(token: string): Buffer | null {
  const digits = token.replace(/[^0-9A-Fa-f]/g, '')
  if (digits.length < 4) return null
  const even = digits.length % 2 === 0 ? digits : digits.slice(0, -1)
  return Buffer.from(even, 'hex')
}

function utf16Be(buffer: Buffer): string {
  const even = buffer.length % 2 === 0 ? buffer : buffer.subarray(0, buffer.length - 1)
  const swapped = Buffer.from(even)
  swapped.swap16()
  return swapped.toString('utf16le')
}

const HEX_TOKEN = /<([0-9A-Fa-f\s]{4,100000})>/g

function scanHexStrings(text: string, matchers: readonly ValueMatcher[], found: Set<string>): void {
  if (!text.includes('<')) return
  for (const match of text.matchAll(HEX_TOKEN)) {
    const bytes = decodeHexToken(match[1]!)
    if (!bytes) continue
    scanText(utf16Be(bytes), matchers, found)
    scanText(bytes.toString('latin1'), matchers, found)
    scanText(bytes.toString('utf16le'), matchers, found)
  }
}

// ---------------------------------------------------------------------------
// Byte-level verification (methods 1-3)
// ---------------------------------------------------------------------------

interface StreamRange {
  start: number
  end: number
}

function streamRanges(buffer: Buffer): StreamRange[] {
  const ranges: StreamRange[] = []
  let index = 0
  for (;;) {
    const at = buffer.indexOf('stream', index, 'latin1')
    if (at < 0) break
    if (at > 0 && isNameCharacter(buffer[at - 1]!)) {
      index = at + 6
      continue
    }
    let start = at + 6
    if (buffer[start] === 0x0d && buffer[start + 1] === 0x0a) start += 2
    else if (buffer[start] === 0x0d || buffer[start] === 0x0a) start += 1
    else {
      index = start
      continue
    }
    const end = buffer.indexOf('endstream', start, 'latin1')
    if (end < 0) break
    ranges.push({ start, end })
    index = end + 9
  }
  return ranges
}

function inflateAll(chunk: Buffer): Buffer[] {
  const inflated: Buffer[] = []
  for (const attempt of [inflateSync, inflateRawSync]) {
    try {
      inflated.push(attempt(chunk))
    } catch {
      // Not a zlib stream (or truncated): there is nothing to decode here.
    }
  }
  return inflated
}

interface ByteScan {
  raw: Set<string>
  hex: Set<string>
  streams: Set<string>
}

function byteScan(buffer: Buffer, matchers: readonly ValueMatcher[]): ByteScan {
  const scan: ByteScan = { raw: new Set(), hex: new Set(), streams: new Set() }
  const latin1 = buffer.toString('latin1')
  scanText(latin1, matchers, scan.raw)
  scanText(buffer.toString('utf8'), matchers, scan.raw)
  scanHexStrings(latin1, matchers, scan.hex)
  for (const range of streamRanges(buffer)) {
    for (const inflated of inflateAll(buffer.subarray(range.start, range.end))) {
      const text = inflated.toString('latin1')
      scanText(text, matchers, scan.streams)
      scanHexStrings(text, matchers, scan.hex)
      const utf8 = inflated.toString('utf8')
      if (utf8 !== text) scanText(utf8, matchers, scan.streams)
    }
  }
  return scan
}

function ordered(found: Set<string>, matchers: readonly ValueMatcher[]): string[] {
  return matchers.map((matcher) => matcher.value).filter((value) => found.has(value))
}

/**
 * Methods 1-3 only: the raw bytes, hexadecimal strings decoded into UTF-16BE,
 * and every stream that zlib can inflate. Kept separate so a caller (and the
 * tests) can see which one saw the value.
 */
export function byteResiduals(bytes: Uint8Array, values: readonly string[]): ByteResiduals {
  const matchers = matchersOf(values)
  if (matchers.length === 0) return { raw: [], hex: [], streams: [] }
  const scan = byteScan(byteView(bytes), matchers)
  return {
    raw: ordered(scan.raw, matchers),
    hex: ordered(scan.hex, matchers),
    streams: ordered(scan.streams, matchers),
  }
}

// ---------------------------------------------------------------------------
// Document graph helpers
// ---------------------------------------------------------------------------

/** Visit every object reachable from the trailer (resolving indirect refs once). */
function walkDocument(ctx: PDFContext, visit: (object: PDFObject) => void): void {
  const refs = new Set<string>()
  const direct = new Set<PDFObject>()
  const walk = (object: PDFObject | undefined): void => {
    if (!object) return
    if (object instanceof PDFRef) {
      const tag = object.toString()
      if (refs.has(tag)) return
      refs.add(tag)
      walk(ctx.lookup(object))
      return
    }
    if (direct.has(object)) return
    direct.add(object)
    visit(object)
    if (object instanceof PDFDict) for (const value of object.values()) walk(value)
    else if (object instanceof PDFArray) for (const value of object.asArray()) walk(value)
    else if (object instanceof PDFStream) for (const value of object.dict.values()) walk(value)
  }
  walk(ctx.trailerInfo.Root)
  walk(ctx.trailerInfo.Info)
  walk(ctx.trailerInfo.Encrypt)
  walk(ctx.trailerInfo.ID)
}

/**
 * Drop every indirect object the current document no longer reaches, so an
 * erased structure cannot survive as an unreferenced object: pdf-lib writes all
 * registered objects, reachable or not.
 */
function dropUnreachableObjects(ctx: PDFContext): number {
  const reachable = new Set<string>()
  const refs = new Set<string>()
  const walk = (object: PDFObject | undefined): void => {
    if (!object) return
    if (object instanceof PDFRef) {
      const tag = object.toString()
      if (refs.has(tag)) return
      refs.add(tag)
      reachable.add(tag)
      walk(ctx.lookup(object))
      return
    }
    if (object instanceof PDFDict) {
      for (const value of object.values()) walk(value)
      return
    }
    if (object instanceof PDFArray) {
      for (const value of object.asArray()) walk(value)
      return
    }
    if (object instanceof PDFStream) {
      for (const value of object.dict.values()) walk(value)
    }
  }
  walk(ctx.trailerInfo.Root)
  walk(ctx.trailerInfo.Info)
  walk(ctx.trailerInfo.Encrypt)
  walk(ctx.trailerInfo.ID)
  let removed = 0
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (reachable.has(ref.toString())) continue
    if (ctx.delete(ref)) removed++
  }
  return removed
}

function countOutlineItems(
  ctx: PDFContext,
  object: PDFObject | undefined,
  seen = new Set<string>(),
): number {
  const root = dictOf(ctx, object)
  if (!root) return 0
  let count = 0
  let current = root.get(name('First'))
  while (current) {
    const tag = current instanceof PDFRef ? current.toString() : ''
    if (tag && seen.has(tag)) break
    if (tag) seen.add(tag)
    const item = dictOf(ctx, current)
    if (!item) break
    count++
    count += countOutlineItems(ctx, item, seen)
    current = item.get(name('Next'))
  }
  return count
}

function countFileSpec(ctx: PDFContext, object: PDFObject | undefined, seen: Set<unknown>): number {
  const dict = dictOf(ctx, object)
  if (!dict) return 0
  const key: unknown = object instanceof PDFRef ? object.toString() : dict
  if (seen.has(key)) return 0
  seen.add(key)
  return 1
}

function countFileSpecs(
  ctx: PDFContext,
  object: PDFObject | undefined,
  seen: Set<unknown>,
): number {
  const array = arrayOf(ctx, object)
  if (array) {
    let count = 0
    for (const item of array.asArray()) count += countFileSpecs(ctx, item, seen)
    return count
  }
  return countFileSpec(ctx, object, seen)
}

function countEmbeddedFiles(
  ctx: PDFContext,
  object: PDFObject | undefined,
  seen: Set<unknown>,
): number {
  const tree = dictOf(ctx, object)
  if (!tree) return 0
  let count = 0
  const names = arrayOf(ctx, tree.get(name('Names')))
  if (names) {
    for (let index = 1; index < names.size(); index += 2) {
      count += countFileSpec(ctx, names.get(index), seen)
    }
  }
  const kids = arrayOf(ctx, tree.get(name('Kids')))
  if (kids) for (const kid of kids.asArray()) count += countEmbeddedFiles(ctx, kid, seen)
  return count
}

function countJsNameTree(ctx: PDFContext, object: PDFObject | undefined): number {
  const tree = dictOf(ctx, object)
  if (!tree) return 0
  let count = 0
  const names = arrayOf(ctx, tree.get(name('Names')))
  if (names) count += Math.floor(names.size() / 2)
  const kids = arrayOf(ctx, tree.get(name('Kids')))
  if (kids) for (const kid of kids.asArray()) count += countJsNameTree(ctx, kid)
  return count
}

function isJavaScriptAction(ctx: PDFContext, object: PDFObject | undefined): boolean {
  const dict = dictOf(ctx, object)
  const subtype = dict?.get(name('S'))
  return subtype instanceof PDFName && subtype.decodeText() === 'JavaScript'
}

function countJsAction(ctx: PDFContext, object: PDFObject | undefined): number {
  const array = arrayOf(ctx, object)
  if (array) {
    let count = 0
    for (const item of array.asArray()) count += countJsAction(ctx, item)
    return count
  }
  return isJavaScriptAction(ctx, object) ? 1 : 0
}

function countAaJavaScript(ctx: PDFContext, object: PDFObject | undefined): number {
  const dict = dictOf(ctx, object)
  if (!dict) return 0
  let count = 0
  for (const value of dict.values()) count += countJsAction(ctx, value)
  return count
}

function countPageLabelRanges(ctx: PDFContext, object: PDFObject | undefined): number {
  const tree = dictOf(ctx, object)
  if (!tree) return 0
  let count = 0
  const nums = arrayOf(ctx, tree.get(name('Nums')))
  if (nums) count += Math.floor(nums.size() / 2)
  const kids = arrayOf(ctx, tree.get(name('Kids')))
  if (kids) for (const kid of kids.asArray()) count += countPageLabelRanges(ctx, kid)
  return count
}

function countStructElements(
  ctx: PDFContext,
  object: PDFObject | undefined,
  seen = new Set<string>(),
): number {
  const dict = dictOf(ctx, object)
  if (!dict) return 0
  const tag = object instanceof PDFRef ? object.toString() : ''
  if (tag && seen.has(tag)) return 0
  if (tag) seen.add(tag)
  let count = 1
  const kids = dict.get(name('K'))
  const array = arrayOf(ctx, kids)
  if (array) {
    for (const kid of array.asArray()) count += countStructElements(ctx, kid, seen)
  } else {
    count += countStructElements(ctx, kids, seen)
  }
  return count
}

/** Optional-content groups defined in /OCProperties plus any typed OCG left in the graph. */
function collectOptionalContentGroups(ctx: PDFContext, catalog: PDFDict): PDFDict[] {
  const groups = new Set<PDFDict>()
  const properties = dictOf(ctx, catalog.get(name('OCProperties')))
  const declared = properties ? arrayOf(ctx, properties.get(name('OCGs'))) : undefined
  if (declared) {
    for (const item of declared.asArray()) {
      const group = dictOf(ctx, item)
      if (group) groups.add(group)
    }
  }
  walkDocument(ctx, (object) => {
    if (!(object instanceof PDFDict) || groups.has(object)) return
    const type = object.get(name('Type'))
    if (type instanceof PDFName && type.decodeText() === 'OCG') groups.add(object)
  })
  return [...groups]
}

function emptyCounts(): ResidualCounts {
  return {
    info: 0,
    xmp: 0,
    outlines: 0,
    attachments: 0,
    layers: 0,
    pageLabels: 0,
    structTree: 0,
    javascript: 0,
  }
}

// ---------------------------------------------------------------------------
// scrubPdfResiduals
// ---------------------------------------------------------------------------

/**
 * Erase the document-level text a redaction engine cannot reach. Whole keys and
 * whole structures are removed (never partial entries), then unreachable objects
 * are dropped so an erased dictionary cannot be written back out on its own.
 */
export async function scrubPdfResiduals(bytes: Uint8Array): Promise<ScrubResidualsResult> {
  const doc = await PDFDocument.load(bytes, LOAD_OPTIONS)
  const ctx = doc.context
  const catalog = doc.catalog
  const counts = emptyCounts()

  // /Info: the whole dictionary goes, so count every entry it held (the six
  // standard text fields plus anything else a producer wrote there).
  const info = dictOf(ctx, ctx.trailerInfo.Info)
  if (info) {
    counts.info = info.keys().length
    ctx.trailerInfo.Info = undefined
  }

  // XMP metadata stream (document-level description).
  if (catalog.has(name('Metadata'))) {
    catalog.delete(name('Metadata'))
    counts.xmp = 1
  }

  // Bookmarks: every item title, counted before the tree is dropped.
  counts.outlines = countOutlineItems(ctx, catalog.get(name('Outlines')))
  catalog.delete(name('Outlines'))

  // Name dictionary: embedded files and JavaScript names go, named
  // destinations stay (they are not text about the people in the document).
  const names = dictOf(ctx, catalog.get(name('Names')))
  const specSeen = new Set<unknown>()
  if (names) {
    counts.attachments += countEmbeddedFiles(ctx, names.get(name('EmbeddedFiles')), specSeen)
    names.delete(name('EmbeddedFiles'))
    counts.javascript += countJsNameTree(ctx, names.get(name('JavaScript')))
    names.delete(name('JavaScript'))
    if (names.keys().length === 0) catalog.delete(name('Names'))
  }
  counts.attachments += countFileSpecs(ctx, catalog.get(name('AF')), specSeen)
  catalog.delete(name('AF'))

  // Optional content: the default configuration goes with the layer names.
  const groups = collectOptionalContentGroups(ctx, catalog)
  counts.layers = groups.filter((group) => group.has(name('Name'))).length
  catalog.delete(name('OCProperties'))
  for (const group of groups) group.delete(name('Name'))

  // Page labels.
  if (catalog.has(name('PageLabels'))) {
    counts.pageLabels = countPageLabelRanges(ctx, catalog.get(name('PageLabels')))
    catalog.delete(name('PageLabels'))
  }

  // Structure tree: drop it wholesale rather than picking /Alt and /ActualText
  // entries, which would leave unknown text behind.
  counts.structTree = countStructElements(ctx, catalog.get(name('StructTreeRoot')))
  catalog.delete(name('StructTreeRoot'))
  catalog.delete(name('MarkInfo'))

  // Actions: /OpenAction, document /AA and page /AA.
  counts.javascript += countJsAction(ctx, catalog.get(name('OpenAction')))
  catalog.delete(name('OpenAction'))
  counts.javascript += countAaJavaScript(ctx, catalog.get(name('AA')))
  catalog.delete(name('AA'))
  for (const page of doc.getPages()) {
    const node = page.node
    counts.javascript += countAaJavaScript(ctx, node.get(name('AA')))
    node.delete(name('AA'))
    counts.attachments += countFileSpecs(ctx, node.get(name('AF')), specSeen)
    node.delete(name('AF'))
  }

  dropUnreachableObjects(ctx)
  return { bytes: await doc.save(SAVE_OPTIONS), counts }
}

// ---------------------------------------------------------------------------
// scrubAnnotations
// ---------------------------------------------------------------------------

/**
 * Annotations differ from the document-level kinds: only the matching fields go
 * (/T author, /Contents body, /M date), the annotation and its other fields stay.
 * When the author or body is blanked the annotation also loses its /AP
 * appearance streams — a FreeText annotation would otherwise keep drawing the
 * erased text. A date-only hit leaves the appearance alone.
 */
export async function scrubAnnotations(
  bytes: Uint8Array,
  values: readonly string[],
): Promise<{ bytes: Uint8Array; counts: { annotations: number } }> {
  const matchers = matchersOf(values)
  if (matchers.length === 0) return { bytes, counts: { annotations: 0 } }

  const doc = await PDFDocument.load(bytes, LOAD_OPTIONS)
  const ctx = doc.context
  let annotations = 0
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let index = 0; index < annots.size(); index++) {
      const annot = dictOf(ctx, annots.get(index))
      if (!annot) continue
      let hit = false
      let visible = false
      for (const key of ANNOTATION_TEXT_KEYS) {
        const found = new Set<string>()
        scanText(textOf(annot.get(name(key))), matchers, found)
        if (found.size === 0) continue
        annot.delete(name(key))
        hit = true
        // A date is metadata; only a blanked author or body leaves an
        // appearance stream that would keep drawing the erased text.
        if (key !== 'M') visible = true
      }
      if (!hit) continue
      if (visible) annot.delete(name('AP'))
      annotations++
    }
  }
  if (annotations === 0) return { bytes, counts: { annotations } }

  dropUnreachableObjects(ctx)
  return { bytes: await doc.save(SAVE_OPTIONS), counts: { annotations } }
}

// ---------------------------------------------------------------------------
// verifyNoResiduals
// ---------------------------------------------------------------------------

function scanOutlineTitles(
  ctx: PDFContext,
  object: PDFObject | undefined,
  matchers: readonly ValueMatcher[],
  found: Set<string>,
  seen = new Set<string>(),
): void {
  const root = dictOf(ctx, object)
  if (!root) return
  let current = root.get(name('First'))
  while (current) {
    const tag = current instanceof PDFRef ? current.toString() : ''
    if (tag && seen.has(tag)) return
    if (tag) seen.add(tag)
    const item = dictOf(ctx, current)
    if (!item) return
    scanText(textOf(item.get(name('Title'))), matchers, found)
    scanOutlineTitles(ctx, item, matchers, found, seen)
    current = item.get(name('Next'))
  }
}

/**
 * Prove that every value is gone. Four independent looks, no shortcuts:
 *  1. the raw bytes
 *  2. hexadecimal strings decoded into UTF-16BE (plus latin1/UTF-16LE)
 *  3. every stream zlib can inflate, searched as latin1/UTF-8
 *  4. the finished file re-read: PDFium text extraction, /Info, outline titles
 *     and annotation fields
 * If a method cannot run the result is not clean (fail closed), because "could
 * not look" is not "not there".
 */
export async function verifyNoResiduals(
  bytes: Uint8Array,
  values: readonly string[],
): Promise<ResidualVerify> {
  const matchers = matchersOf(values)
  if (matchers.length === 0) return { clean: true, found: [] }
  const found = new Set<string>()

  // Methods 1-3.
  const scan = byteScan(byteView(bytes), matchers)
  for (const hit of [...scan.raw, ...scan.hex, ...scan.streams]) found.add(hit)

  let inspected = true

  // Method 3, second opinion: decode every indirect stream through pdf-lib so a
  // false `endstream` inside binary data cannot hide a stream from the scan.
  let doc: PDFDocument | undefined
  try {
    doc = await PDFDocument.load(bytes, LOAD_OPTIONS)
  } catch {
    inspected = false
  }
  if (doc) {
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFRawStream)) continue
      try {
        const decoded = decodePDFRawStream(object).decode()
        const text = Buffer.from(decoded).toString('latin1')
        scanText(text, matchers, scan.streams)
        scanHexStrings(text, matchers, scan.hex)
      } catch {
        // Unsupported filter (for example a JPEG image): not text, and the
        // raw-byte scan above already covered its stored bytes.
      }
    }
    for (const hit of [...scan.streams, ...scan.hex]) found.add(hit)

    // Method 4a: /Info, outline titles and annotation text fields.
    const ctx = doc.context
    const info = dictOf(ctx, ctx.trailerInfo.Info)
    if (info) {
      for (const [, object] of info.entries()) {
        scanText(textOf(object), matchers, found)
        scanText(object.toString(), matchers, found)
      }
    }
    scanOutlineTitles(ctx, doc.catalog.get(name('Outlines')), matchers, found)
    for (const page of doc.getPages()) {
      const annots = page.node.Annots()
      if (!annots) continue
      for (let index = 0; index < annots.size(); index++) {
        const annot = dictOf(ctx, annots.get(index))
        if (!annot) continue
        for (const key of ANNOTATION_TEXT_KEYS)
          scanText(textOf(annot.get(name(key))), matchers, found)
        scanText(textOf(annot.get(name('RC'))), matchers, found)
      }
    }
  }

  // Method 4b: PDFium text extraction (the text layer the reader actually sees).
  try {
    const extracted = await readPdfText(bytes)
    scanText(extracted.info.title ?? '', matchers, found)
    scanText(extracted.info.author ?? '', matchers, found)
    for (const page of extracted.pages) scanText(page.text, matchers, found)
  } catch {
    inspected = false
  }

  return {
    clean: inspected && found.size === 0,
    found: ordered(found, matchers),
  }
}
