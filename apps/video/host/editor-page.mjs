/**
 * The editing page as the app shows it: the kit's own page with the app's
 * language and theme, and without what belongs to the kit's maker (its name
 * and mark, its desktop app, its community, its account and updates).
 *
 * The kit's folder is not changed: a small folder of ours holds the changed page, and a
 * link to the kit's built files.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ownWords } from './own-words.mjs'

/** The kit's languages by the app's; any other app language reads English. */
const LANGUAGES = { ko: 'ko', en: 'en', ja: 'ja', es: 'es', zh: 'zh-CN', 'zh-TW': 'zh-CN' }

/** What a title says until the person writes in it, by the kit's languages. */
const FIRST_WORDS = {
  ko: '제목을 입력하세요',
  en: 'Type a title',
  ja: 'タイトルを入力',
  es: 'Escribe un título',
  'zh-CN': '输入标题',
}

/**
 * The library's tabs that have nothing to show here, by their place in the row
 * (templates, stickers, effects): the kit fills them from its maker's site, and
 * the app does not connect to it. Media (1), the recorder (2) and text (6) are
 * the person's; sound effects (4) and music (5) are the app's own
 * (`sound-library.mjs`), as are filters (8) and transitions (10)
 * (`library.mjs`). A tab comes back when the app has something of its own to
 * put in it.
 */
const EMPTY_LIBRARY_TABS = [3, 7, 9]

/**
 * Buttons that could only fail here. The recorder's tab also holds voices of
 * paid services and the copying of a voice by one; smoothing a face
 * needs a model, and a cover a browser, that the app does not carry.
 */
const NOT_WORKING = [
  '[data-studio-library]:has([data-voice-mine]) [data-drawer-rail]',
  '[data-voice-mine] > :nth-child(n + 3)',
  // what the effects of a clip say of their models and their speed
  '[data-section="vision-status"]',
  '[data-section="beauty"]',
  '[data-cover-tile]',
  // putting captions in another language asks a service: the AI panel can do it
  '[data-captions-make]:has([aria-haspopup="listbox"])',
  // its own settings: an account and services of the kit's maker
  '[data-openfilm-settings]',
  // sharing with the maker's community
  '#ctxmenu-share',
  '#ctxmenu-publish',
  // of the kit's own exports, what it draws in a browser: films, GIFs, pictures,
  // see-through clips and the mixed sound; clips as they are, captions and the
  // project's archive work
  '[role="dialog"] nav div:has(> div > button svg.lucide-film)',
  '[role="dialog"] nav button:has(svg.lucide-layers) + button:has(svg.lucide-layers)',
  '[role="dialog"] nav button:has(svg.lucide-audio-lines)',
]

/** Parts of the kit's page the app does not show: its menu and mark, its desktop app, the other workbench. */
const HIDDEN = [
  ...EMPTY_LIBRARY_TABS.map(
    (place) =>
      `[data-studio-library] nav:not([data-drawer-rail] nav) button[aria-pressed]:nth-child(${place})`,
  ),
  ...NOT_WORKING,
  // asks the kit's own chat, which the app's AI panel stands in for
  'button:has(> svg.lucide-message-square-plus)',
  // its menu: the only button of the bar whose label holds the product's name
  '[data-titlebar] button[aria-label*="IeumOffice"]',
  '[data-titlebar] button[aria-label*="OpenFilm"]',
  '[data-desktop-offer]',
  '[data-work-mode]',
]

/**
 * The app's one accent (DESIGN.md; `--brand-accent` in packages/ui/src/tokens.css) in place of the
 * kit's. The doubled attribute outweighs the kit's own rule, whichever of the two comes last. The
 * kit's switches have a white knob in both themes, so the dark one needs a deeper track.
 */
export const ACCENT = {
  light: { accent: '#4338ca', 'on-accent': '#ffffff', 'switch-on': '#4338ca' },
  dark: { accent: '#a5b4fc', 'on-accent': '#141414', 'switch-on': '#6366f1' },
}
const accentRule = (theme, where) =>
  `${where} { ${Object.entries(ACCENT[theme])
    .map(([name, color]) => `--${name}: ${color};`)
    .join(' ')} }`
const ACCENT_RULES = [
  accentRule('light', ':root:root, [data-theme=light][data-theme]'),
  accentRule('dark', ':root[data-theme=dark][data-theme], [data-theme=dark][data-theme]'),
].join('\n')

/**
 * A sound's row in the library: its name, its group, its length, and the
 * buttons that show when it is pointed at. Beside the list of groups the row
 * is narrow, and the kit gives the name what is left, which was nothing. The
 * name comes first here: the group gives way before it, and the buttons take
 * no room until they show.
 */
const SOUND_ROW = '[data-library-audio].grid > span:last-child > span:first-child'
const SOUND_ROW_RULES = [
  `${SOUND_ROW} > span:first-child { flex-shrink: 1; min-width: 2em; }`,
  `${SOUND_ROW} > span:nth-child(2) { flex-shrink: 1000; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`,
  `[data-library-audio].grid:not(:hover):not(:focus-within) > span:last-child > span:first-child > span:last-child > .invisible { display: none; }`,
].join('\n')

/** The kit's Export button: the app exports in its place (`App.tsx` hears the message). */
const EXPORT_BUTTON = '[data-titlebar] button[aria-haspopup="dialog"]:has(svg.lucide-upload)'

/** the name of a step of music dipped once speech was heard, in the page's history (own-words.mjs) */
const DIP_STEP = 'ieum.music.dipStep'

/** ms an undo waits for the film its step wrote to be shown (stepsInTurn) */
const STEP_PATIENCE = 2000

/** how many of the films the app made last are known */
const OWN_FILMS = 20

/**
 * Tells the kit's page which saves of the film are the app's own (the AI's
 * edits and their undo): `App.tsx` says when one begins and, when it is over,
 * the film it left. The page may read the new film before or after that, so
 * both count. vendor/video-kit/bundle.mjs (CHANGES) has the page ask.
 * Runs in the page: nothing outside of the function is there.
 */
export function knowOwnEdits(page, kept) {
  let making = 0
  const films = []
  page.addEventListener('message', (event) => {
    const edit = event.data?.ieumVideoEdit
    if (!edit || event.source !== page.parent) return
    making = Math.max(0, making + (edit.begun ? 1 : -1))
    if (edit.film) films.push(edit.film)
    if (films.length > kept) films.shift()
  })
  page.ieumOwnEdit = (film) => making > 0 || films.includes(JSON.stringify(film))
  /* a film the server wrote for the person's own edit, its music fitted with it (fitSteps) */
  page.ieumOwnFilm = (film) => {
    films.push(JSON.stringify(film))
    if (films.length > kept) films.shift()
  }
}

/**
 * The page's step of an edit undoes what the server wrote for it. The server fits the app's music in the same write
 * (music-fit.mjs), which the ops the page sent do not say, and may have written them over a film the page had not
 * shown yet (the app's own write a moment before). Undone as the page works it out from those ops, the edit would be
 * taken back and the music left as it was fitted to it, or the undo refused. So once the edit is written (or made
 * again), its undo is worked out anew: from the film the server wrote it over (`ieumBefore`, vendor/video-kit
 * CHANGES) to the one it wrote, every clip that differs among those it touched. Each film the server writes for the
 * person's edits is theirs, not another program's write over them. vendor/video-kit/bundle.mjs (CHANGES) calls this.
 * Runs in the page: nothing outside of the function is there.
 */
export function fitSteps(page) {
  const rows = (film) =>
    new Map((film?.tracks ?? []).flatMap((t) => t.clips.map((c) => [c.id, JSON.stringify(c)])))
  page.ieumStepWritten = (step, { record, one, done, before, ops, inverse }) => {
    const written = done?.value
    if (!written) return
    page.ieumOwnFilm?.(written)
    // the film the step's next undo or redo starts from (ieumStepReady)
    if (record === 'undo' && one) one.ieumShown = JSON.stringify(written)
    const made = record === 'do' ? step : record === 'redo' ? one : null
    if (!made) return
    made.ieumShown = JSON.stringify(written)
    const over = done.ieumBefore ?? before
    const was = rows(over)
    const now = rows(written)
    const touched = [...new Set([...was.keys(), ...now.keys()])]
      .filter((id) => was.get(id) !== now.get(id))
      .map((clip) => ({ op: 'fields', clip, fields: {} }))
    try {
      made.undo = inverse(over, written, [...ops, ...touched])
    } catch {
      /* the undo the page worked out stays: the server fits the music again as it is undone */
    }
  }
}

/**
 * The page's undo and redo: the step to take is the one next when the key was pressed (`kind`: 'undo' takes the
 * last of `steps().done`, 'redo' of `undone`). They wait for the writes going on (`queue`), so the step has the undo
 * worked out from the film the server wrote (fitSteps), and for that film to be the one the page shows (`shown`):
 * the page takes a written film once it is drawn, within PRESENT_WITHIN_MS (a second) of the kit. A film another
 * write put there since is never the step's own: after `patience` it goes on, and the kit says when the step cannot
 * be taken. A step of the app's own (ownSteps) put on the list meanwhile is not taken in its place: the person did
 * not see it when they pressed the key. Null: nothing to take.
 * vendor/video-kit/bundle.mjs (CHANGES) calls this. Runs in the page: nothing outside of the function is there.
 */
export function stepsInTurn(page, patience) {
  const listOf = (steps, kind) => (kind === 'undo' ? steps.done : steps.undone) ?? []
  page.ieumStepReady = async (queue, kind, steps, shown) => {
    const asked = listOf(steps(), kind).at(-1) ?? null
    await queue.current
    const want = asked?.ieumShown
    const until = Date.now() + patience
    while (want && JSON.stringify(shown()?.value) !== want && Date.now() < until) {
      await new Promise((done) => page.setTimeout(done, 40))
    }
    // taken meanwhile (or left out, as a step that could not be taken): nothing more to do for this key
    return asked && listOf(steps(), kind).includes(asked) ? asked : null
  }
}

/**
 * Steps of the app's own (music dipped once speech was heard, music-fit.mjs) in the page's history: the frame's
 * parent (`App.tsx`) says one was made, and the page's undo and redo of it ask the parent to do them. The history
 * keeps such a step as one of another file; vendor/video-kit/bundle.mjs (CHANGES) gives each project's
 * (`ieumRecords`). Runs in the page: nothing outside of the function is there.
 */
export function ownSteps(page, label) {
  let asked = 0
  const ask = (kind, token) =>
    new Promise((answer) => {
      const id = ++asked
      const hear = (event) => {
        if (event.source !== page.parent || event.data?.ieumStepAnswer?.id !== id) return
        page.removeEventListener('message', hear)
        answer(event.data.ieumStepAnswer.why ?? null)
      }
      page.addEventListener('message', hear)
      page.parent.postMessage({ ieumStepAsk: { id, kind, token } }, '*')
    })
  page.addEventListener('message', (event) => {
    const made = event.data?.ieumOwnStep
    if (!made || event.source !== page.parent) return
    page.ieumRecords?.[made.project]?.(label, {
      undo: () => ask('undo', made.token),
      redo: () => ask('redo', made.token),
    })
  })
}

/**
 * Asks the app for the color of a clip's plain background: a question to the
 * frame's parent (`App.tsx`) and its answer. Null when there is no plain one,
 * or no answer soon. Runs in the page: nothing outside of the function is there.
 */
export function askBackground(page, patience) {
  let asked = 0
  page.ieumBackground = (clip) =>
    new Promise((answer) => {
      const id = ++asked
      const hear = (event) => {
        if (event.source !== page.parent || event.data?.ieumBackground?.id !== id) return
        done(event.data.ieumBackground.color ?? null)
      }
      const done = (color) => {
        page.removeEventListener('message', hear)
        answer(color)
      }
      page.addEventListener('message', hear)
      page.setTimeout(() => done(null), patience)
      page.parent.postMessage({ ieumBackground: { id, clip } }, '*')
    })
}

const escaped = (value) => JSON.stringify(String(value)).replaceAll('<', '\\u003c')

/** What the kit calls a track of captions, in the language of its page. */
export function captionsName(kit, language) {
  const file = join(kit, 'plugins', 'cut', 'i18n', `${LANGUAGES[language] ?? 'en'}.json`)
  return JSON.parse(readFileSync(file, 'utf8')).captionTrack?.name ?? 'Captions'
}

/** Runs in the page before anything else does. */
const beforeStart = ({ language, theme, canHear }) => `<script>
window.ieumNoSpeech = ${!canHear}
window.ieumWords = ${JSON.stringify(ownWords(LANGUAGES[language] ?? 'en')).replaceAll('<', '\\u003c')}
window.ieumFirstWords = ${escaped(FIRST_WORDS[LANGUAGES[language] ?? 'en'])}
try {
  localStorage.setItem('openfilm.language', ${escaped(LANGUAGES[language] ?? 'en')})
  localStorage.setItem('openfilm.theme', ${escaped(theme)})
} catch {}
const exportByApp = (event) => {
  event.preventDefault()
  event.stopImmediatePropagation()
  parent.postMessage('ieum-video-export', '*')
}
addEventListener('click', (event) => {
  if (window !== parent && event.target.closest?.(${escaped(EXPORT_BUTTON)})) exportByApp(event)
}, true)
// the same by key: Ctrl+M, Cmd+M on a Mac
addEventListener('keydown', (event) => {
  const plain = !event.shiftKey && !event.altKey && event.ctrlKey !== event.metaKey
  if (window !== parent && plain && event.code === 'KeyM') exportByApp(event)
}, true)
if (window !== parent) (${knowOwnEdits})(window, ${OWN_FILMS})
;(${fitSteps})(window)
;(${stepsInTurn})(window, ${STEP_PATIENCE})
if (window !== parent) (${ownSteps})(window, ${escaped(DIP_STEP)})
;(${askBackground})(window, 6000)
</script>
<style>${HIDDEN.join(',')} { display: none !important; }
${ACCENT_RULES}
${SOUND_ROW_RULES}</style>`

/** Makes the page's folder and returns it. Call again with another look: the next opening has it. */
export function editorPage({ kit, home, look, canHear = false }) {
  const dist = join(kit, 'studio', 'ui', 'dist')
  const dir = join(home, 'editor')
  mkdirSync(dir, { recursive: true })
  const assets = join(dir, 'assets')
  const target = join(dist, 'assets')
  // a link left by another kit folder is made again; only ever a link is taken away here
  const linked = lstatSync(assets, { throwIfNoEntry: false })?.isSymbolicLink()
  if (linked && (!existsSync(assets) || realpathSync(assets) !== realpathSync(target))) {
    unlinkSync(assets)
  }
  if (!existsSync(assets)) symlinkSync(target, assets, 'junction')
  const page = readFileSync(join(dist, 'index.html'), 'utf8')
    .replace(/<title>[^<]*<\/title>/, '<title></title>')
    .replace(/<link rel="icon"[^>]*>/, '')
    .replace(/<head>/, `<head>\n<meta charset="utf-8">\n${beforeStart({ ...look, canHear })}`)
  writeFileSync(join(dir, 'index.html'), page)
  return dir
}
