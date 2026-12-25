/**
 * The video editing kit the video editor runs on: download, verify, trim.
 *
 * The repository pins the kit in kit.json (release, URL, the npm integrity
 * hash, what is kept). Nothing of the kit is checked in but its license: the
 * release's package is downloaded once into vendor/video-kit/.cache
 * (gitignored), verified, and unpacked from there.
 *
 * Three things differ from the release. The kit's name in the texts of its
 * built page becomes this product's, because the name and mark are the
 * maker's (its license, MIT, covers the code; the license and notices ship as
 * they are). And the packages it would draw or think with (a browser of its
 * own, two model runtimes) are stand-ins that say they are not there: the app
 * draws in its own windows. And a few places of its code are changed
 * (CHANGES).
 *
 * Two things are added. The app's own transitions and filters go into the
 * kit's library (apps/video/host/library.mjs, their pictures in
 * apps/video/library/). And the kit's planner of transitions and color, which
 * only its page has as TypeScript, is bundled as `edit-model.mjs` beside it, so
 * an edit the AI asks for is the one the person's hand would make.
 *
 * Output: apps/video/out/kit/ (KIT_OUT), a node_modules folder, so the kit
 * finds itself and the stand-ins by name.
 */
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { KEY_START } from '../../apps/video/host/film-looks.mjs'
import { libraryEntries } from '../../apps/video/host/library.mjs'
import { MUSIC_PLACE } from '../../apps/video/host/sounds.mjs'
import { KIT_FONT, TITLE_FONT, TITLE_FONTS, titleFaces } from '../../apps/video/host/titles.mjs'
import { globToRegExp, isSafeEntryName } from '../drawio/bundle.mjs'
import * as korean from './korean-captions.mjs'

export const VENDOR_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = join(VENDOR_DIR, '..', '..')
const CACHE_DIR = join(VENDOR_DIR, '.cache')
export const KIT_OUT = join(ROOT, 'apps', 'video', 'out', 'kit')
/** the app's part of the library: what it lists, and its pictures */
const LIBRARY_LISTS = ['library.mjs', 'titles.mjs', 'film-looks.mjs'].map((file) =>
  join(ROOT, 'apps', 'video', 'host', file),
)
/** the app's own typeface, which a title starts in */
const UI_FONT = join(ROOT, 'packages', 'ui', 'ui-fonts')
const LIBRARY_FILES = join(ROOT, 'apps', 'video', 'library')

export const loadConfig = () => JSON.parse(readFileSync(join(VENDOR_DIR, 'kit.json'), 'utf8'))

/** This product's name, from the one place that defines it. */
export function productName() {
  const source = readFileSync(join(ROOT, 'packages', 'i18n', 'src', 'product.ts'), 'utf8')
  const name = /export const PRODUCT_NAME\s*(?::[^=]+)?=\s*'([^']+)'/.exec(source)?.[1]
  if (!name) throw new Error('PRODUCT_NAME was not found in packages/i18n/src/product.ts')
  return name
}

/** throws unless the bytes hash to the npm integrity value (`sha512-<base64>`) */
export function verifyIntegrity(bytes, integrity, label) {
  const [algorithm, expected] = integrity.split(/-(.*)/s)
  const actual = createHash(algorithm).update(bytes).digest('base64')
  if (actual !== expected) {
    throw new Error(
      `${label}: not the pinned release (vendor/video-kit/kit.json)\n  expected ${expected}\n  actual   ${actual}`,
    )
  }
}

/** The files of an npm package (a gzipped tar), by their path inside `package/`. */
export function* packageFiles(archive) {
  const tar = gunzipSync(archive)
  let longName = null
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512)
    if (header[0] === 0) break
    const text = (from, length) =>
      header.toString('utf8', from, from + length).replace(/\0.*$/s, '')
    const size = parseInt(text(124, 12).trim() || '0', 8)
    const type = text(156, 1)
    const bytes = tar.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
    if (type === 'x') {
      longName = /\d+ path=([^\n]*)\n/.exec(bytes.toString('utf8'))?.[1] ?? null
      continue
    }
    if (type === 'g') continue
    const prefix = text(345, 155)
    const name = longName ?? (prefix ? `${prefix}/${text(0, 100)}` : text(0, 100))
    longName = null
    if (type !== '0' && type !== '') {
      if (type === '5') continue
      throw new Error(`the package holds an entry that is no file: ${name}`)
    }
    const path = name.replace(/^[^/]+\//, '')
    if (!isSafeEntryName(path)) throw new Error(`unsafe path in the package: ${name}`)
    yield { path, bytes }
  }
}

/** Whether a file of the release is part of the bundle. */
export function isShipped(path, config) {
  const matches = (patterns) => patterns.some((p) => globToRegExp(p).test(path))
  const plugin = /^plugins\/([^/]+)\//.exec(path)?.[1]
  if (plugin !== undefined && !config.plugins.includes(plugin)) return false
  return matches(config.keep) || !matches(config.remove)
}

/** The kit's name in a text a person reads, not in an identifier or a key of the code. */
const SHOWN_NAME = /(?<![\w$.])OpenFilm(?![\w$]|\s*[:=(])/g
export const withProductName = (text, name) => text.replace(SHOWN_NAME, name)

/** A stand-in module: the kit imports `chromium` by name as it starts, and launches it only to draw. */
export const standIn = (name) => `// Stands in for ${name}, which this app does not carry.
const missing = () => Promise.reject(new Error('${name} is not part of this app'))
export const chromium = { launch: missing, executablePath: () => '' }
export default { chromium }
`

/** The kit's library index with the app's own groups and things in it. */
export function withOwnLibrary(index, own = libraryEntries()) {
  const ids = new Set(index.items.map((item) => item.id))
  const twice = own.items.find((item) => ids.has(item.id))
  if (twice) throw new Error(`the kit's library has "${twice.id}" of its own`)
  const groups = { ...index.groups }
  for (const [cat, list] of Object.entries(own.groups)) {
    groups[cat] = [...(groups[cat] ?? []), ...list]
  }
  return { ...index, groups, items: [...index.items, ...own.items] }
}

const TITLE_PAGE = 'library/text/text/files/text.html'
/** the kit's file that loads its models, and what the app puts in its place */
const NO_MODELS = {
  path: 'plugins/film/lib/vision-analyzer.mjs',
  ours: join(VENDOR_DIR, 'no-models.mjs'),
}
const literally = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PAGE = /^studio\/ui\/dist\/.*\.js$/
/** the kit's library on its server: what it lists, and where its files are */
const SOUND_LIBRARY = 'studio/server/library.mjs'
const HANGUL = '/\\p{Script=Hangul}/u'

/**
 * What the app changes in the kit's code, each in exactly one place: the build
 * stops when a release has none or several. They are in the kit's built page,
 * but for those that name another file (`where`). What only has to go out of
 * sight is hidden by apps/video/host/editor-page.mjs instead.
 */
export const CHANGES = [
  {
    // The app's music follows the picture (apps/video/host/music-fit.mjs). A
    // person's edit is fitted in the same write, so the film is never written
    // without its music fitted, and one step holds both.
    name: "the app's music, fitted in the person's edit",
    where: 'plugins/film/server/film.mjs',
    find: /const value = applyOps\(start, ops\);\n/g,
    put: () =>
      'const value = (globalThis.ieumFilmEdit ?? ((_root, _before, edited) => edited))(root, current.value, applyOps(start, ops), { undo });\n',
  },
  {
    // and the server says what film the edit was made on, as it wrote it:
    // with the fitting, and with what another write had put there first
    name: 'the film an edit was written over',
    where: 'plugins/film/server/film.mjs',
    find: /return \{ text: done\.text, rev: done\.rev, view: rebased/g,
    put: () =>
      'return { ieumBefore: done.current.value ?? null, text: done.text, rev: done.rev, view: rebased',
  },
  {
    // The page works out how to undo an edit from the ops it sent; what the
    // server fitted with them (above) was not in them. Once the edit is
    // written, the step it made (or made again) is made to undo the film the
    // server wrote, back to the one it wrote it over
    // (`window.ieumStepWritten`, apps/video/host/editor-page.mjs).
    name: "the person's step undoes what was fitted with it",
    find: /(const ([\w$]+)=\{undo:([\w$]+)\(([\w$]+),([\w$]+),([\w$]+)\),redo:\6,label:[\w$]+,at:Date\.now\(\),[^;]*;[\w$]+\([\w$]+=>([\w$]+)==="do"\?[\w$]+\([\w$]+,\2\):([\w$]+)\?[\s\S]{0,600}?typeof ([\w$]+)\?\.rev!="string"[\s\S]{0,1600}?,[\w$]+=[\w$]+\.current===0\?\9\.value:null;)/g,
    put: (all, _head, step, inverse, before, _after, ops, record, one, done) =>
      `${all}window.ieumStepWritten?.(${step},{record:${record},one:${one},done:${done},before:${before},ops:${ops},inverse:${inverse}});`,
  },
  {
    // An undo pressed while the edit before it is still being written would
    // take the step as the page worked it out from its ops, on the film as
    // the page had it, not as the server wrote it with the music fitted. The
    // page's undo and redo wait for the writes going on, and for the film
    // written to be the one shown, then take the step that was next when the
    // key was pressed (`window.ieumStepReady`, editor-page.mjs).
    name: "undo and redo after the edit's write",
    find: /(const [\w$]+=([\w$]+)\.current;if\(![\w$]+\|\|![\w$]+\.length\)return Promise\.resolve\(null\);[\s\S]{0,4000}?([\w$]+)\.current\.then\(async\(\)=>\{const [\w$]+=await [\w$]+\.outside\[[\s\S]{0,3000}?)([\w$]+)\.current\(\(\)=>\{(const ([\w$]+)=([\w$]+)\(([\w$]+)\.current,"undo"\);return \6\?[\w$]+\(\6,"undo"\):void 0)\}\)(\},\[[\w$]+\]\),[\w$]+=[\w$]+\.useCallback\(\(\)=>\{)\4\.current\(\(\)=>\{(const ([\w$]+)=\7\(\8\.current,"redo"\);return \11\?[\w$]+\(\11,"redo"\):void 0)\}\)/g,
    put: (_all, head, shown, queue, turn, undo, _u, next, steps, between, redo) => {
      // the step taken is the one that was next when the key was pressed: an app's step written meanwhile waits
      const ready = (body, kind) =>
        body.replace(
          `=${next}(${steps}.current,"${kind}");`,
          `=window.ieumStepReady?await window.ieumStepReady(${queue},"${kind}",()=>${steps}.current,()=>${shown}.current):${next}(${steps}.current,"${kind}");`,
        )
      return `${head}${turn}.current(async()=>{${ready(undo, 'undo')}})${between}${turn}.current(async()=>{${ready(redo, 'redo')}})`
    },
  },
  {
    // A step of the app's own (music dipped once speech was heard) goes into
    // the page's history, so the page's undo takes it back as well. The
    // history keeps such steps of other files (`record`); the page finds a
    // project's by its id (editor-page.mjs).
    name: "the app's own steps in the page's history",
    find: /(function [\w$]+\(([\w$]+),[\w$]+,[\w$]+,[\w$]+,\{presentOnDraw:[\s\S]{0,20000}?)(return\{film:[\w$]+\?\.value\?\?null,rev:[\w$]+\?\.rev\?\?null,[\s\S]{0,200}?record:([\w$]+),)/g,
    put: (_all, head, project, ret, record) =>
      `${head}(window.ieumRecords??={})[${project}]=${record};${ret}`,
  },
  {
    // The page takes any save of the film by others as a program writing over
    // the person's edits: a clip that no longer starts where an edit put it
    // counts as an edit undone, and the page offers to put it back. The app's
    // AI works on the film as it is and moves clips on purpose, so a film it
    // made (`window.ieumOwnEdit`, editor-page.mjs) is taken as it is.
    name: "the app's own edits",
    find: /([\w$]+)==="server"\)\{(?=const [\w$]+=[\w$]+\(([\w$]+)\.current,([\w$]+),)/g,
    put: (_rule, from, last, film) =>
      `${from}==="server"&&!(window.ieumOwnEdit?.(${film})&&(${last}.current=${film},!0))){`,
  },
  {
    // Captions from speech are the app's (apps/video/host/speech.mjs). Where its
    // engine is not there (`window.ieumNoSpeech`, editor-page.mjs), the panel
    // starts with writing them by hand, and with no such tab.
    name: 'captions where nothing hears speech',
    find: /useState\("speech"\),([\w$]+)=\[(\{id:"speech",label:[\w$]+\("plugin\.cut\.assetDrawer\.captionsFromSpeech"\)\}),/g,
    put: (_start, tabs, tab) =>
      `useState(window.ieumNoSpeech?"hand":"speech"),${tabs}=[...window.ieumNoSpeech?[]:[${tab}],`,
  },
  {
    // The tab of voices opens on the recorder; its other parts are services.
    name: 'the recorder first in the tab of voices',
    find: /\?\?\(([\w$]+)==="text"\?(?=[\w$]+:\1==="captions"\?"speech":)/g,
    put: (_start, tab) => `??(${tab}==="voice"?"record":${tab}==="text"?`,
  },
  {
    name: 'the name of that tab',
    find: /\?\?([\w$]+)\.id:([\w$]+)\(`assetDrawer\.cat_\$\{([\w$]+)\}`\)/g,
    put: (_name, tab, say, id) =>
      `??${tab}.id:${say}(${id}==="voice"?"assetDrawer.voiceRecord":\`assetDrawer.cat_\${${id}}\`)`,
  },
  {
    // sharing goes to the kit's maker, whom the app does not reach
    name: 'no sharing of the film',
    find: /\?(?=[\w$]+\.jsx\("button",\{type:"button",disabled:[^{}]*,onClick:\(\)=>\{[\w$]+\(\),[\w$]+\([\w$]+\.projectId\)\},className:"[^"]*",children:[\w$]+\("assetDrawer\.shareFilm"\)\}\))/g,
    put: () => '&&!1?',
  },
  {
    // A title's typefaces hold no Korean: the app's (apps/video/host/titles.mjs)
    // are beside them, and a title is in the first of them until one is picked.
    name: 'the typefaces of a title',
    where: TITLE_PAGE,
    find: /(?=@font-face \{ font-family: 'Smiley Sans')/g,
    put: () => `${titleFaces()}\n`,
  },
  {
    name: 'the typeface a title starts in',
    where: TITLE_PAGE,
    find: new RegExp(`(--font: )${literally(KIT_FONT)}`, 'g'),
    put: (_all, what) => `${what}${TITLE_FONT}`,
  },
  {
    // the words alone moved: a band or a label stood there empty till they came
    name: "a title's motions, on its box too",
    where: TITLE_PAGE,
    find: /(border-radius: var\(--box-radius\);\n)(\}\n\.t \{[^}]*?)( {2}animation:\n[^}]*?forwards;\n)/g,
    put: (_all, box, words, motions) => `${box}${motions}${words}`,
  },
  {
    // what the page reads where a title has set nothing
    name: 'the same typeface in the panel',
    find: new RegExp(`("--font":")${literally(KIT_FONT)}`, 'g'),
    put: (_all, what) => `${what}${TITLE_FONT}`,
  },
  {
    // the cards show a look in the title's own typefaces
    name: 'the typefaces on the cards',
    find: /=\[(?=\["Smiley Sans","SmileySans\.woff2","woff2"\])/g,
    put: () =>
      `=[${TITLE_FONTS.map((f) => `${JSON.stringify([f.family, f.file, 'woff2'])},`).join('')}`,
  },
  {
    // the kit lists only looks fetched from its community; the app's come with it
    name: 'the looks of a title in the library',
    find: /=>([\w$]+)\.by&&\((?=[\w$]+\.includes\(\1\.id\)\|\|)/g,
    put: (_all, group) => `=>(!${group}.by||`,
  },
  {
    name: 'no taking those out of it',
    find: /(kind:"pack",name:([\w$]+)\.name,)(?=group:`)/g,
    put: (_all, what, group) => `${what}official:!${group}.by,`,
  },
  {
    name: 'the first words of a title',
    find: /\{return [\w$]+\(`\$\{[\w$]+\}\/\$\{[\w$]+\}`\)\?\.name\.en\?\?"Default text"\}/g,
    put: (kit) => `{return window.ieumFirstWords??${kit.slice('{return '.length)}`,
  },
  {
    // the app's words for some of the kit's (apps/video/host/own-words.mjs)
    name: "the app's own words",
    find: /(function [\w$]+\(([\w$]+),([\w$]+)\)\{const ([\w$]+)=)(?=[\w$]+\(\2,\3\);return typeof \4=="string"\?\4:null\})/g,
    put: (_all, start, _words, key) => `${start}window.ieumWords?.[${key}]??`,
  },
  {
    // Of the ways to take a background out, the one by its color needs no model.
    name: 'a background taken out by its color',
    // Its switch starts with the color the picture's edge has (editor-page.mjs asks the app).
    find: /(clipId:([\w$]+)\}\)(?:(?!clipId:)[\s\S]){0,9000}?)\(\)=>([\w$]+)\.commit\(\(\)=>\(\{\[([\w$]+)\.cutout\]:([\w$]+)\.cutout\?null:"1"\}\)\)/g,
    put: (_all, before, clip, look, vars, now) => {
      const { tolerance, spill, trim } = KEY_START
      const on = `[${vars}.cutout]:"1",[${vars}.mode]:"3",[${vars}.keyTolerance]:"${tolerance}",[${vars}.despill]:"${spill}",[${vars}.shrink]:"${trim}"`
      return `${before}()=>${now}.cutout?${look}.commit(()=>({[${vars}.cutout]:null,[${vars}.mode]:null})):window.ieumBackground(${clip}).then(color=>${look}.commit(()=>({${on},...color?{"--of-cutout-color":color}:{}})))`
    },
  },
  {
    name: 'no choice of the other ways',
    find: /[\w$]+\.jsx\([\w$]+,\{label:[\w$]+\("plugin\.cut\.videoEffects\.mode"\),value:[^{}]*?options:\[1,4,2,0,3\]\.map\([\w$]+=>\(\{[^{}]*\{[\w$]+\}[^{}]*\}\)\),onCommit:[\w$]+=>[\w$]+\.commit\(\(\)=>\(\{[^{}]*\}\)\)\}\),/g,
    put: () => '',
  },
  {
    // The app's sound effects and music come with the app, not with this
    // bundle, so a sound changes without a new pack. The server process sets
    // `globalThis.ieumSounds` before it loads the kit
    // (apps/video/host/sound-library.mjs): a place of the sounds is found
    // there, a file or null; any other place (undefined) as the kit does.
    name: "the app's sounds, where the library finds a file",
    where: SOUND_LIBRARY,
    find: /function located\(\/\*\* @type \{string\} \*\/ rel\) \{\n/g,
    put: (start) =>
      `${start}  const ieum = globalThis.ieumSounds?.locate(rel);\n  if (ieum !== undefined) return ieum;\n`,
  },
  {
    // and their groups and things in the index the library reads
    name: "the app's sounds in the library's index",
    where: SOUND_LIBRARY,
    find: /\(read\('index\.json', \{ version: 1, groups: \{\}, items: \[\] \}\)\)/g,
    put: (read) => `((globalThis.ieumSounds?.index ?? ((own) => own))${read})`,
  },
  {
    // The app's music is fetched the first time it is heard or put in
    // (apps/video/src/main/music-fetch.ts), as the kit's own sounds are: the
    // page shows it fetching and says when it could not be, and waits before
    // it puts one in. Its place is the app's (`ieum-music/`), never the maker's.
    name: "the app's music, fetched before it is put in",
    find: /(=>([\w$]+)\.id\.startsWith\("audio\/"\)\|\|)(?=\2\.id\.startsWith\("stickers\/emoji\/"\))/g,
    put: (_all, start, item) =>
      `${start}${item}.id.startsWith(${JSON.stringify(`${MUSIC_PLACE}/`)})||`,
  },
  {
    // and the server counts it among what is to be fetched first
    name: "the app's music among what is fetched first",
    where: SOUND_LIBRARY,
    find: /(\|\| PUBLISHED\.some\(\(part\) => item\.id\.startsWith\(part\)\));/g,
    put: (_all, kit) => `${kit} || globalThis.ieumSounds?.fetches?.(item.id) === true;`,
  },
  {
    // and has the app fetch it (sound-library.mjs `fetch`): a file, or null
    // when it could not be; any other place (undefined) as the kit does
    name: "the app's music, fetched by the app",
    where: SOUND_LIBRARY,
    find: / {2}if \(isCommunity\(rel\)\) return fetchCommunity\(libraryCache\(\), rel\);\n/g,
    put: (start) =>
      `${start}  const ieum = globalThis.ieumSounds?.fetch?.(rel);\n  if (ieum !== undefined) return ieum;\n`,
  },
  {
    // An export draws captions whose words are timed frame by frame, as one
    // may light its words while they are said. Only a look for :past or :future
    // words does that, and the kit tests for it beside this: without one, a
    // caption is one picture, and the export ten times as fast.
    name: 'timed words that look the same',
    where: 'plugins/film/lib/direct.mjs',
    find: / \|\| vtt\.cues\.some\(\(c\) => \/<\\d\+:\\d\\d\/\.test\(c\.text\)\)/g,
    put: () => '',
  },
  {
    // A Korean line is kept whole, up to a long sentence, and cut by what its
    // words say (below), not at the last space of so many characters.
    name: 'whole lines in Korean',
    where: 'studio/server/transcripts.mjs',
    find: /cells\(t\.slice\(from, i \+ 1\)\) >= MAX_CELLS;/g,
    put: () => `cells(t.slice(from, i + 1)) >= (${HANGUL}.test(t) ? 6 * MAX_CELLS : MAX_CELLS);`,
  },
  {
    // The kit knows when a word starts, and guesses how long it lasts by a pace
    // too quick for Korean: it heard pauses after most words, and cut there.
    name: 'the pace of Korean',
    where: 'studio/server/subtitle-segments.mjs',
    find: /Math\.min\(R\.msPerCell, room \/ total\)/g,
    put: () => 'Math.min(HANGUL.test(t) ? 2 * R.msPerCell : R.msPerCell, room / total)',
  },
  {
    name: 'where a Korean caption breaks',
    where: 'studio/server/subtitle-segments.mjs',
    find: /if \(next\.cjk && LEANS_BACK\.has\(next\.core\)\) cost \+= C\.leansBack;/g,
    put: (chinese) => `${chinese}
    if (HANGUL.test(next.core)) {
      if (${korean.LEANS_BACK}.test(next.core)) cost += C.leansBack;
      else if (!trail && ${korean.LEANS_FORWARD}.test(a.core)) cost += C.leansForward;
      else if (${korean.CLOSES}.test(a.core)) cost += C.particle;
      else if (${korean.PARTICLE}.test(a.core)) cost -= 1;
    }`,
  },
]

/** A file of the kit with the changes it has a place for; `made` counts them by name. */
export function withChanges(path, text, made = new Map()) {
  const here = ({ where = PAGE }) => (typeof where === 'string' ? where === path : where.test(path))
  return CHANGES.filter(here).reduce(
    (code, { name, find, put }) =>
      code.replace(find, (...match) => {
        made.set(name, (made.get(name) ?? 0) + 1)
        return put(...match)
      }),
    text,
  )
}

/** The parts of the kit's page that plan an edit, by the file each is in. */
const EDIT_MODEL = `
export { WHITE_PAGE, findTransitions, planRemoveTransition, planTransition } from './plugins/film/src/lib/transitions.ts'
export { cutMovesOn, headStyle, joinedStyle, restStyle, withCutMove } from './plugins/film/src/lib/clip-presets.ts'
export { mainTrackOf } from './plugins/film/src/lib/timeline-edit.ts'
export { gradeFilter, gradeOf, withGrade } from './plugins/film/src/lib/grade.ts'
export { declared, withDeclarations } from './plugins/film/src/lib/clip-look.ts'
export { clipFilter, filterWrite } from './plugins/cut/src/lib/clip-color.ts'
export { LOOK_VARS, MOTION_VARS, currentOf, textVars, textWords, withLook, withMotion, withVars, withWords } from './plugins/film/src/lib/text-look.ts'
`
const FILM_PAGE = `
export { declared, withDeclarations } from './clip-look.ts'
export { withGrade } from './grade.ts'
`

/** Bundles EDIT_MODEL into `file`; what it needs of the kit's own modules stays with the kit. */
async function bundleEditModel(kitDir, file) {
  const { build } = await import('esbuild')
  await build({
    stdin: { contents: EDIT_MODEL, resolveDir: kitDir, sourcefile: 'edit-model.ts', loader: 'ts' },
    outfile: file,
    bundle: true,
    format: 'esm',
    platform: 'node',
    external: ['openfilm/*'],
    logLevel: 'error',
    banner: {
      js: '// Bundled from the editing kit (LICENSE beside the kit). Made by vendor/video-kit.',
    },
    plugins: [
      {
        // the whole page for three functions of it
        name: 'film-page',
        setup(b) {
          b.onResolve({ filter: /^@openfilm\/film\/page$/ }, () => ({
            path: 'page',
            namespace: 'film',
          }))
          b.onLoad({ filter: /.*/, namespace: 'film' }, () => ({
            contents: FILM_PAGE,
            loader: 'ts',
            resolveDir: join(kitDir, 'plugins', 'film', 'src', 'lib'),
          }))
        },
      },
    ],
  })
}

/** The bytes of a pinned npm package: from `cacheDir` when it is there, else downloaded; verified either way. */
export async function ensurePackage(
  config,
  { cacheDir = CACHE_DIR, fetchImpl = globalThis.fetch, log = console.log } = {},
) {
  const what = `${config.name} ${config.version}`
  const dest = join(cacheDir, `${config.name.replace('/', '-')}-${config.version}.tgz`)
  if (existsSync(dest)) {
    const bytes = readFileSync(dest)
    verifyIntegrity(bytes, config.integrity, `cached ${dest} (delete it to download it again)`)
    return bytes
  }
  log(`${what}: downloading ${config.url}`)
  const res = await fetchImpl(config.url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`download failed: ${config.url}: HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  verifyIntegrity(bytes, config.integrity, `downloaded ${config.url}`)
  mkdirSync(cacheDir, { recursive: true })
  writeFileSync(`${dest}.part`, bytes)
  renameSync(`${dest}.part`, dest)
  return bytes
}

const filesIn = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()

/** Writes the bundle to `outDir` unless it is already the one this config makes. */
export async function prepareKit({ outDir = KIT_OUT, log = console.log } = {}) {
  const config = loadConfig()
  const name = productName()
  // the bundle depends on the pin, the product's name, this file and the app's library
  const hash = createHash('sha256').update(JSON.stringify(config)).update(name)
  for (const file of [
    fileURLToPath(import.meta.url),
    join(VENDOR_DIR, 'korean-captions.mjs'),
    NO_MODELS.ours,
    ...LIBRARY_LISTS,
    join(UI_FONT, TITLE_FONTS[0].file),
    ...filesIn(LIBRARY_FILES),
  ]) {
    hash.update(file).update(readFileSync(file))
  }
  const stamp = hash.digest('hex')
  const stampFile = join(outDir, '.stamp')
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) return { fresh: false }

  const archive = await ensurePackage(config, { log })
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
  const modules = join(outDir, 'node_modules')
  let files = 0
  let size = 0
  const changes = new Map()
  for (const { path, bytes } of packageFiles(archive)) {
    if (!isShipped(path, config)) continue
    const shown = /^studio\/ui\/dist\/.*\.(js|html)$|^plugins\/[^/]+\/i18n\//.test(path)
    let out = bytes
    if (shown || CHANGES.some(({ where }) => where === path)) {
      const text = bytes.toString('utf8')
      out = Buffer.from(withChanges(path, shown ? withProductName(text, name) : text, changes))
    }
    if (path === NO_MODELS.path) out = readFileSync(NO_MODELS.ours)
    const file = join(modules, config.name, ...path.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, out)
    files++
    size += out.length
  }
  for (const stub of config.stubs) {
    const dir = join(modules, ...stub.split('/'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: stub, version: '0.0.0', type: 'module', main: 'index.js' }),
    )
    writeFileSync(join(dir, 'index.js'), standIn(stub))
  }
  if (!readdirSync(modules).includes(config.name)) throw new Error('the package was empty')
  for (const { name: change } of CHANGES) {
    const times = changes.get(change) ?? 0
    if (times !== 1)
      throw new Error(`the place in the kit for "${change}" was found ${times} times`)
  }
  const kitDir = join(modules, config.name)
  const index = join(kitDir, 'library', 'index.json')
  writeFileSync(index, JSON.stringify(withOwnLibrary(JSON.parse(readFileSync(index, 'utf8')))))
  cpSync(LIBRARY_FILES, join(kitDir, 'library'), { recursive: true })
  for (const file of [TITLE_FONTS[0].file, 'Pretendard-OFL.txt']) {
    cpSync(join(UI_FONT, file), join(kitDir, dirname(TITLE_PAGE), 'fonts', file))
  }
  await bundleEditModel(kitDir, join(outDir, 'edit-model.mjs'))
  writeFileSync(stampFile, stamp)
  log(`video kit ${config.version}: ${files} files, ${Math.round(size / 1e6)} MB`)
  return { fresh: true, files, size }
}
