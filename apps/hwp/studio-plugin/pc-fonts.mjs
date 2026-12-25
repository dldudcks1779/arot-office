/**
 * The PC's fonts in the editor's font lists from the start.
 *
 * The studio reads only the fonts it found last time; looking at the PC again is the
 * 찾기 button in its options dialog, so a user who never pressed it saw the seven base
 * fonts and the document's own, and a font installed later stayed out of the list. On a
 * website that is deliberate (the browser asks the user before listing the fonts); the app
 * already lets its pages list them, as the Word, Excel and PowerPoint pickers do.
 *
 * At start-up the editor asks the PC for its font list. That answer is cheap: names only.
 * The studio's own detection then reads each font file's name table for the Korean names,
 * which touches every installed file, so it runs only when the list differs from what the
 * studio kept (first run, a font installed or removed). Nothing is shown or asked; a refused
 * or failed look leaves the kept list and the 찾기 button as they were.
 *
 * A font that is not on the PC is drawn with another one, while the document keeps its
 * name: a document from Hancom Office shows its 함초롬 fonts on a PC without Hancom Office
 * in a look-alike. The font lists and the font box mark such a font (markFontOption,
 * watchFontBox), and the app tells which of a document's fonts are drawn that way
 * (missingFonts). Until the start-up look is over, and when the kept records did not come
 * from the PC's own list, whether a font is there is not known and nothing is marked.
 */

import { forgetEquationFonts, hasNativeCanvasFont, setNativeCanvasFont } from './equation-fonts.mjs'

/**
 * Version of what the kept font records hold. The records the studio keeps in the page's
 * storage were read by older code (fewer names per font, Korean legacy names unread); the
 * PC's font list looks the same to sameFaces, so without this mark they would be trusted
 * forever. A kept list without the current mark is detected anew once.
 */
export const PC_FONTS_META_VERSION = '2'
const META_VERSION_KEY = 'ieum:pc-fonts-meta-version'
const STUDIO_STORAGE_KEY = 'rhwp-local-fonts'

function pageStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** Whether the studio kept a font list that the current code did not read. */
function keptListIsStale(storage) {
  try {
    return (
      storage?.getItem(STUDIO_STORAGE_KEY) != null &&
      storage.getItem(META_VERSION_KEY) !== PC_FONTS_META_VERSION
    )
  } catch {
    return false
  }
}

/** Module specifier the studio-pc-fonts patches import; build-studio.mjs aliases it. */
export const PC_FONTS_MODULE = '@ieum/pc-fonts'

// the studio's canvas font substitution imports these from the same module (equation-fonts.mjs)
export { installEquationFonts, isEquationGlyphFont } from './equation-fonts.mjs'

/** The studio's names that are not one font: its generic families and its font sets. */
const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace'])
const FONT_SET_PREFIX = '__fontset__'

/**
 * What the studio knows of the PC's fonts (installFontPresence): its lookup of a name, its
 * records, the fonts its canvas probe found, and where and when its kept records came from.
 * @type {null | {
 *   resolveLocalFont: (name: string) => unknown,
 *   records: () => ReadonlyArray<{ family?: string; fullName?: string; postscriptName?: string; displayName?: string; aliases?: readonly string[] }>,
 *   detected: () => Iterable<string>,
 *   state: () => { source: string | null; count?: number; detectedAt?: unknown },
 * }}
 */
let presence = null
/** Every name of the studio's records, compared as the studio does, for the records it had then. */
let recordNames = { key: '', names: new Set(), compact: new Set() }
/** Settles when the start-up look at the PC's fonts is over, however it ended. */
let settled = Promise.resolve()
/**
 * The studio's work on the document's fonts that a font change set off (noteFontsApplying),
 * while the change is being told; null when it set none off.
 * @type {null | Promise<unknown>}
 */
let applying = null
/**
 * The words a missing font is marked with, in the app's language (setMissingFontLabels).
 * @type {null | { tag: string, hint: string }}
 */
let labels = null
/**
 * The toolbar's font box, once watchFontBox has it.
 * @type {null | HTMLSelectElement}
 */
let fontBox = null

/** A font name the way the studio compares them (its `normalizeFontAlias`). */
const alias = (value) =>
  typeof value === 'string'
    ? value
        .replaceAll('\u0000', '')
        .normalize('NFC')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase('en-US')
    : ''

/** A font name with spaces, hyphens and underscores dropped: `Haansoft Batang` = `HaansoftBatang`. */
const compactAlias = (value) => alias(value).replace(/[\s\-_]+/g, '')

/**
 * Names of one font file: the several ways a font is written (Korean and English family,
 * PostScript name, name with a weight letter). A document may use any of them while the PC's
 * list holds another. Only names of the same font program go together: a font that merely
 * stands in for another (바탕 for 함초롬바탕) is a different font and is not listed.
 */
const EQUIVALENT_FONT_GROUPS = [
  ['HY그래픽', 'HY그래픽M', 'HYGraphic-Medium', 'HYGraphic'],
  ['HY헤드라인', 'HY헤드라인M', 'HYHeadLine-Medium', 'HYHeadLine'],
  ['HY신명조', 'HY신명조M', 'HYSinMyeongJo-Medium', 'HYSinMyeongJo'],
  ['HY중고딕', 'HY중고딕M', 'HYGothic-Medium', 'HYGothic'],
  ['HY견고딕', 'HYGothic-Extra'],
  ['HY견명조', 'HYMyeongJo-Extra'],
  ['HY궁서', 'HY궁서B', 'HYGungSo-Bold'],
  ['HY목각파임', 'HY목각파임B', 'HYMokGak-Bold'],
  ['HY엽서', 'HY엽서M', 'HY엽서L', 'HY엽서B', 'HYPost-Medium', 'HYPost-Light'],
  ['HY울릉도', 'HY울릉도M', 'HY울릉도B'],
  ['HY나무', 'HY나무M', 'HY나무B', 'HY나무L'],
  ['HY바다', 'HY바다M', 'HY바다L', 'HY바다B'],
  ['HY얕은샘물', 'HY얕은샘물M'],
  ['HY백송', 'HY백송B'],
  ['HY산', 'HY산B'],
  ['HY강', 'HY강M', 'HY강B'],
  ['Haansoft Batang', '한컴바탕', 'HaansoftBatang'],
  ['Haansoft Dotum', '한컴돋움', 'HaansoftDotum'],
  ['HCR Batang', '함초롬바탕', 'HCRBatang'],
  ['HCR Dotum', '함초롬돋움', 'HCRDotum'],
  ['휴먼명조', 'HumanMyeongJo'],
  ['휴먼고딕', 'HumanGothic'],
  ['맑은 고딕', 'Malgun Gothic'],
  ['바탕', 'Batang'],
  ['바탕체', 'BatangChe'],
  ['돋움', 'Dotum'],
  ['돋움체', 'DotumChe'],
  ['굴림', 'Gulim'],
  ['굴림체', 'GulimChe'],
  ['궁서', 'Gungsuh'],
  ['궁서체', 'GungsuhChe'],
  ['나눔고딕', 'NanumGothic'],
  ['나눔명조', 'NanumMyeongjo'],
]

/** Compact name of a font → the compact names of every way that font is written. */
const EQUIVALENT_COMPACT = (() => {
  const map = new Map()
  for (const group of EQUIVALENT_FONT_GROUPS) {
    const names = group.map(compactAlias)
    for (const name of names) map.set(name, names)
  }
  return map
})()

/** The name the studio keys one listed face by: PostScript name, else full name, else family. */
const faceKey = (face) => alias(face.postscriptName) || alias(face.fullName) || alias(face.family)

/**
 * Whether the kept records already hold exactly the faces the PC lists now: as many faces,
 * and each listed one known under some name of a record (a record merges the names the
 * enumeration gave with those read from the file). Records the studio found by trying a
 * name (a presence probe) are not part of the list and are left out.
 */
export function sameFaces(listed, kept) {
  const faces = kept.filter((record) => record.detectionSource !== 'font-presence-probe')
  const now = new Set(listed.map(faceKey).filter(Boolean))
  if (now.size !== faces.length) return false
  const known = new Set(
    faces.flatMap((record) =>
      [record.postscriptName, record.fullName, record.family, ...(record.aliases ?? [])].map(alias),
    ),
  )
  for (const key of now) if (!known.has(key)) return false
  return true
}

/**
 * How many of the PC's fonts one detection reads the file of, on Linux, when the app did
 * not say. There the page keeps each font file it read open until its next garbage
 * collection, and a detection does not pause: on a PC with thousands of fonts the page ran
 * into the open-file limit a desktop session starts programs with (1024) and stopped for
 * good (#488). The app reads the page's own limit and passes half of it in the editor's
 * address (`fontReads`, src/main/font-file-reads.ts); this is half of that common limit,
 * for an editor started without it.
 */
export const LINUX_FONT_FILE_READS = 512

/** The share the app passed in the editor's address, else LINUX_FONT_FILE_READS. */
export function linuxFontFileReads(search = globalThis.location?.search ?? '') {
  const given = Number(new URLSearchParams(search).get('fontReads') ?? '')
  return Number.isSafeInteger(given) && given > 0 ? given : LINUX_FONT_FILE_READS
}

/**
 * Whether this editor runs inside a hidden `--headless-export` window (`&headless=1`).
 * Electron keeps `document.visibilityState === 'visible'` on hidden windows with
 * `backgroundThrottling: false`, so headless runs carry an explicit marker instead of
 * relying on visibility alone.
 */
export function isHeadlessStudio(search = globalThis.location?.search ?? '') {
  return new URLSearchParams(search).get('headless') === '1'
}

/** The host window's IPC reader for per-face SFNT metadata, when hosted inside the app. */
function defaultHostFontNamesReader() {
  try {
    const fn = globalThis.parent?.hwpApi?.readFontNames
    return typeof fn === 'function' ? (faces) => fn(faces) : null
  } catch {
    return null
  }
}

/**
 * Reads per-face SFNT name and style metadata from the host main process when running inside
 * the app, so the renderer never calls `FontData.blob()` across every installed font (#488,
 * #591). Returns null only when no host reader exists (standalone browser), letting the
 * caller fall back to blob reads there; inside the app a failed lookup returns empty slots
 * and never falls back to renderer blob reads.
 * @param {ReadonlyArray<{ family?: string; fullName?: string; postscriptName?: string; style?: string }>} fontDataList
 * @param {null | ((faces: ReadonlyArray<{ family: string; fullName: string; postscriptName: string; style: string }>) => Promise<ReadonlyArray<unknown>>)} [reader]
 */
export async function readHostFontNames(fontDataList, reader = defaultHostFontNamesReader()) {
  if (!reader) return null
  if (fontDataList.length === 0) return []
  try {
    const queries = fontDataList.map((face) => ({
      family: typeof face?.family === 'string' ? face.family : '',
      fullName: typeof face?.fullName === 'string' ? face.fullName : '',
      postscriptName: typeof face?.postscriptName === 'string' ? face.postscriptName : '',
      style: typeof face?.style === 'string' ? face.style : '',
    }))
    const resolved = await reader(queries)
    if (!Array.isArray(resolved)) return new Array(fontDataList.length).fill(null)
    return Array.from({ length: fontDataList.length }, (_, index) => {
      const entry = resolved[index]
      return entry && typeof entry === 'object' ? entry : null
    })
  } catch (error) {
    console.warn('[pc-fonts] Host font metadata lookup failed; using enumerated names only:', error)
    return new Array(fontDataList.length).fill(null)
  }
}

/** A name with a letter beyond ASCII: the PC's list gives a font's name in the PC's language first. */
const LOCAL_NAME = /[\u0080-\uffff]/

/**
 * Which fonts of the PC's list the studio's detection reads the file of, by their place in
 * the list (the studio-font-file-reads patch asks): every one, except on Linux past
 * `reads` (linuxFontFileReads). There the fonts the list names in the PC's language go first (on
 * a Korean PC the Korean fonts, whose other name a document may use), then the rest in
 * the list's order. A font that is not read keeps the names the list gives, without those
 * in its file. The choice follows from the list alone: a detection run again reads the same
 * files, and a file read again is not opened again.
 * @param {ReadonlyArray<{ family?: string; fullName?: string }>} listed
 * @returns {(index: number) => boolean}
 */
export function fontFilesToRead(
  listed,
  platform = globalThis.navigator?.platform ?? '',
  reads = linuxFontFileReads(),
) {
  if (!/Linux/.test(platform) || listed.length <= reads) return () => true
  const local = (face) => LOCAL_NAME.test(`${face.family ?? ''}${face.fullName ?? ''}`)
  const read = new Set()
  for (const first of [true, false]) {
    for (let index = 0; index < listed.length && read.size < reads; index += 1) {
      if (local(listed[index]) === first) read.add(index)
    }
  }
  return (index) => read.has(index)
}

/** Resolves once the page is visible: the enumeration refuses a hidden page (a tab opened behind another). */
function whenVisible(doc) {
  if (!doc || doc.visibilityState === 'visible') return Promise.resolve()
  return new Promise((resolve) => {
    const onShow = () => {
      if (doc.visibilityState !== 'visible') return
      doc.removeEventListener('visibilitychange', onShow)
      resolve()
    }
    doc.addEventListener('visibilitychange', onShow)
  })
}

/**
 * @param {{
 *   queryLocalFonts?: () => Promise<ReadonlyArray<{ family?: string; fullName?: string; postscriptName?: string }>>,
 *   loadStored: () => Promise<unknown>,
 *   records: () => ReadonlyArray<{ family?: string; fullName?: string; postscriptName?: string; aliases?: readonly string[]; detectionSource?: string }>,
 *   detect: () => Promise<unknown>,
 *   changed: () => void,
 *   document?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>,
 * }} studio
 * @returns {Promise<boolean>} whether the studio's list was detected anew
 */
export function refreshPcFonts(studio) {
  const run = refresh(studio)
  settled = run.then(() => remarkFontBox())
  return run
}

async function refresh(studio) {
  const headless = studio.headless ?? isHeadlessStudio()
  if (headless) {
    try {
      await studio.loadStored()
    } catch (error) {
      console.warn('[pc-fonts] Stored font list not loaded in headless mode:', error)
    }
    return false
  }
  if (!studio.queryLocalFonts) return false
  try {
    await whenVisible(studio.document)
    await studio.loadStored()
    const listed = await studio.queryLocalFonts()
    if (listed.length === 0) return false
    const storage = studio.storage ?? pageStorage()
    const stale = keptListIsStale(storage)
    if (!stale && sameFaces(listed, studio.records())) return false
    await studio.detect()
    try {
      storage?.setItem(META_VERSION_KEY, PC_FONTS_META_VERSION)
    } catch {
      // a page that refuses storage looks again next time
    }
    // the PC's fonts changed: an equation font may have come or gone
    forgetEquationFonts()
    forgetPcFontProbe()
    // The studio hears of the change at once and works the document's fonts out again on
    // its own time: until then its substitution and its lookup of a document's font name
    // answer as before the look, so the look is over only once that work is.
    applying = null
    studio.changed()
    const work = applying
    applying = null
    if (work) await work.catch(() => {})
    return true
  } catch (error) {
    console.warn('[pc-fonts] PC font list not refreshed; the kept list stays:', error)
    return false
  }
}

/**
 * Takes the work the studio starts on the document's fonts when told the PC's fonts changed
 * (the studio-pc-fonts patch hands it over from the studio's own listener) and gives it back.
 */
export function noteFontsApplying(work) {
  applying = Promise.resolve(work)
  return work
}

/** Hands over what the studio knows of the PC's fonts; the studio-pc-fonts patch calls it at start-up. */
export function installFontPresence(probe) {
  presence = probe
  recordNames = { key: '', names: new Set(), compact: new Set() }
  forgetPcFontProbe()
}

/** How long a print waits for the start-up look at the PC's fonts before it goes on. */
export const PRINT_FONTS_WAIT_MS = 30_000

/**
 * Whether the pages for print can be drawn in the fonts the screen shows (print-fonts.mjs),
 * once the start-up look at the PC's fonts is over: a print asked for in the first seconds
 * of a document would otherwise go out in the engine's fonts. A page that is not shown (a
 * headless export, a tab behind another) is never given the PC's list, so it is answered
 * at once; a look that takes longer than `wait` ms is not waited for further.
 */
export async function printFontsReady({
  wait = PRINT_FONTS_WAIT_MS,
  doc = globalThis.document,
  headless = isHeadlessStudio(),
} = {}) {
  if (headless || (doc?.visibilityState && doc.visibilityState !== 'visible')) return pcFontsKnown()
  let timer
  try {
    await Promise.race([
      settled.catch(() => {}),
      new Promise((resolve) => {
        timer = setTimeout(resolve, wait)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
  return pcFontsKnown()
}

/** Resolves once the start-up look at the PC's fonts is over. */
export function whenPcFontsSettled() {
  return settled
}

/**
 * Whether a font is on this PC: true or false, or undefined while that is not known (before
 * the start-up look, with records from the studio's name probe alone, or for a generic
 * family or a font set). A font is there when the studio finds a record by that name, a
 * record carries the name (the studio's own font list shows records by names its lookup
 * does not take, a variable font's for one), or its canvas probe found it.
 */
export function fontOnPc(name) {
  if (!presence || typeof name !== 'string') return undefined
  const key = alias(name)
  if (!key || name.trim().startsWith(FONT_SET_PREFIX) || GENERIC_FAMILIES.has(key)) {
    return undefined
  }
  const state = presence.state()
  if (state.source !== 'local-font-access') return undefined
  const trimmed = name.trim()
  if (presence.resolveLocalFont(trimmed)) return true
  const records = namesOfRecords(state)
  if (records.names.has(key)) return true
  const compact = compactAlias(name)
  if (records.compact.has(compact)) return true
  const detected = new Set()
  for (const found of presence.detected()) {
    if (alias(found) === key) return true
    detected.add(compactAlias(found))
  }
  if (detected.has(compact)) return true
  // the same font program written another way (HY그래픽 and HY그래픽M, 한컴바탕 and Haansoft Batang)
  for (const other of EQUIVALENT_COMPACT.get(compact) ?? []) {
    if (records.compact.has(other) || detected.has(other)) return true
  }
  return pcResolvesFont(trimmed, key) === true
}

/**
 * Whether the studio holds the PC's own font list. Until it does (the first seconds of a
 * document, a window that was never shown, a PC that refuses the list) its substitution
 * leaves out fonts it cannot vouch for, installed ones too.
 */
export function pcFontsKnown() {
  return Boolean(presence) && presence.state().source === 'local-font-access'
}

/**
 * The names an installed font goes by to the browser (its PostScript name, its full name),
 * for the font the studio draws `name` with from this PC; null when the PC's own list does
 * not hold it. A print document names the same face with them (`local()`), so the paper
 * shows the font file the page showed.
 */
export function localFontFace(name) {
  if (!presence || typeof name !== 'string' || !name.trim()) return null
  if (presence.state().source !== 'local-font-access') return null
  const record = presence.resolveLocalFont(name.trim())
  if (!record || record.detectionSource === 'font-presence-probe') return null
  const names = []
  for (const value of [record.postscriptName, record.fullName]) {
    if (typeof value === 'string' && value.trim() && !names.includes(value.trim())) {
      names.push(value.trim())
    }
  }
  return names.length > 0 ? names : null
}

/** The names of the studio's records, gathered again only when it detected anew. */
function namesOfRecords(state) {
  const key = `${state.count ?? ''}|${String(state.detectedAt ?? '')}`
  if (recordNames.key === key && recordNames.names.size > 0) return recordNames
  const names = new Set()
  const compact = new Set()
  for (const record of presence.records()) {
    const all = [record.family, record.fullName, record.postscriptName, record.displayName]
    for (const value of [...all, ...(record.aliases ?? [])]) {
      const name = alias(value)
      if (name) {
        names.add(name)
        compact.add(compactAlias(value))
      }
    }
  }
  recordNames = { key, names, compact }
  return recordNames
}

/**
 * How the PC is asked whether a font is there, past the lists: a test hands its own, else
 * the page's canvas (when the studio's font substitution was set aside, see
 * equation-fonts.mjs). Returns true, false, or null when it cannot be asked.
 * @type {null | ((name: string) => boolean | null)}
 */
let systemFontProbe = null
/** What the probe answered, by font. */
const probeAnswers = new Map()

/** Replaces the way the PC is asked (tests), and forgets what it answered. */
export function setSystemFontProbe(given) {
  systemFontProbe = given
  probeAnswers.clear()
}

/** Forgets what the PC answered: its fonts may have changed. */
export function forgetPcFontProbe() {
  probeAnswers.clear()
}

const PROBE_SAMPLES = ['mmmmmmmmmwwwwwwwWMWMWM0123456789', '한글가나다라마바사아자차카타파하']
const PROBE_FALLBACKS = ['monospace', 'serif', 'sans-serif']
const PROBE_BOXES = [
  'actualBoundingBoxAscent',
  'actualBoundingBoxDescent',
  'actualBoundingBoxLeft',
  'actualBoundingBoxRight',
]

/** Whether a font the page loaded itself (a web font) carries this name. */
function pageLoadedFont(key) {
  try {
    for (const face of globalThis.document?.fonts ?? []) {
      if (face.status === 'unloaded' || face.status === 'error') continue
      if (alias(String(face.family).replace(/^['"]|['"]$/g, '')) === key) return true
    }
  } catch {
    // a page without a font set
  }
  return false
}

/**
 * Asks the canvas, through the page's own font setter, whether the PC resolves this family:
 * a family it lacks is drawn as the fallback, with the fallback's width and ink box. The
 * ink box is read too because a font whose Hangul is one em wide has the width of the
 * fallback's.
 */
function canvasHasFont(name, key) {
  if (!hasNativeCanvasFont() || pageLoadedFont(key)) return null
  try {
    const context = globalThis.document?.createElement?.('canvas')?.getContext?.('2d')
    if (!context) return null
    const quoted = `"${name.replace(/["\\]/g, '')}"`
    const measure = (stack, sample) => {
      if (!setNativeCanvasFont(context, `72px ${stack}`)) return null
      return context.measureText(sample)
    }
    for (const fallback of PROBE_FALLBACKS) {
      for (const sample of PROBE_SAMPLES) {
        const own = measure(`${quoted}, ${fallback}`, sample)
        const other = measure(fallback, sample)
        if (!own || !other) return null
        if (Math.abs(own.width - other.width) > 0.1) return true
        for (const box of PROBE_BOXES) {
          const a = own[box]
          const b = other[box]
          if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > 0.5) return true
        }
      }
    }
    return false
  } catch {
    return null
  }
}

function pcResolvesFont(name, key) {
  if (probeAnswers.has(key)) return probeAnswers.get(key)
  const answer = systemFontProbe ? systemFontProbe(name) : canvasHasFont(name, key)
  // an answer is kept; "cannot be asked" is asked again
  if (answer !== null && answer !== undefined) probeAnswers.set(key, answer)
  return answer ?? null
}

/** The names, once each and in their order, of the fonts known not to be on this PC. */
export function missingFonts(names) {
  const seen = new Set()
  const missing = []
  for (const name of names) {
    if (typeof name !== 'string') continue
    const trimmed = name.trim()
    if (seen.has(trimmed)) continue
    seen.add(trimmed)
    if (fontOnPc(trimmed) === false) missing.push(trimmed)
  }
  return missing
}

/** Sets the words a missing font is marked with and marks the font box anew. */
export function setMissingFontLabels(given) {
  labels = { tag: given.tag, hint: given.hint }
  remarkFontBox()
}

/** Marks one entry of the studio's font menu when its font is not on this PC. */
export function markFontOption(button, name) {
  if (!labels || fontOnPc(name) !== false) return
  const tag = button.ownerDocument.createElement('span')
  tag.textContent = labels.tag
  tag.style.marginInlineStart = '8px'
  tag.style.color = 'var(--color-text-muted)'
  tag.style.fontSize = 'var(--font-size-sm)'
  button.append(tag)
  button.title = `${name}: ${labels.hint}`
}

/**
 * Marks the font box when the font it shows is not on this PC: a dotted underline, and the
 * hint as its tooltip. The box keeps its own tooltip otherwise.
 */
export function markFontBox(box, name) {
  const missing = labels !== null && fontOnPc(name) === false
  if (box.dataset.ieumTitle === undefined) box.dataset.ieumTitle = box.title
  box.title = missing && labels ? `${name}: ${labels.hint}` : box.dataset.ieumTitle
  box.style.textDecoration = missing ? 'underline dotted' : ''
}

/**
 * Marks the toolbar's font box whenever the studio sets the font it shows. The studio sets
 * it in several places (the caret's font, the language choice, the menu, a refreshed list),
 * all through the box's value, so the box's own value property passes each one on.
 */
export function watchFontBox(box) {
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')
  if (!own?.get || !own.set) return
  Object.defineProperty(box, 'value', {
    configurable: true,
    get: () => own.get.call(box),
    set: (value) => {
      own.set.call(box, value)
      markFontBox(box, own.get.call(box))
    },
  })
  fontBox = box
}

function remarkFontBox() {
  if (fontBox) markFontBox(fontBox, fontBox.value)
}

/** The engine's own names for a document's font program, as it leads a canvas font list with. */
const ENGINE_FONT_ALIAS = /^__rhwp_(?:ttf|intrinsic)__/

/**
 * Whether a name in a canvas font list is the engine's alias for the document's font
 * program (`__rhwp_ttf__함초롬바탕`) and not a font. Only a host that hands the studio font
 * files turns such a name into a font; this app draws with the PC's fonts, where it names
 * nothing. Weighed as the document's font it is "not on this PC", and the studio then put
 * its stand-in (바탕, 맑은 고딕) before the font the document names: the page showed every
 * such font in the stand-in, while a print or a PDF drew the font itself.
 */
export function isEngineFontAlias(name) {
  return typeof name === 'string' && ENGINE_FONT_ALIAS.test(name)
}

/** The document's font name an engine alias stands for (`__rhwp_ttf__함초롬바탕` → 함초롬바탕). */
export function engineAliasTarget(name) {
  return isEngineFontAlias(name) ? name.replace(ENGINE_FONT_ALIAS, '') : null
}
