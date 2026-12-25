/**
 * Draws the pictures of the video editor's transitions and filters: the sample
 * photo-like scene the filters are shown on, and for each transition a still
 * of its middle and a short loop. All of it is drawn here from nothing, so the
 * pictures are the app's own. Run again when apps/video/host/library.mjs
 * changes; the results are checked in.
 *
 *   node_modules/.bin/electron tools/video-library-pictures.cjs   (needs ffmpeg)
 */
const { app, BrowserWindow } = require('electron')
const { execFileSync } = require('node:child_process')
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const ROOT = join(__dirname, '..')
const OUT = join(ROOT, 'apps', 'video', 'library')
const SIZE = 180
const FPS = 20
const COLUMNS = 8
/** seconds a shot stands still before and after it moves */
const HOLD = 0.3

const scene = ({ sky, sun, sunAt, far, mid, near, extra }) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">${sky.map((c, i) => `<stop offset="${i / (sky.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>
<radialGradient id="g"><stop offset="0" stop-color="${sun}" stop-opacity=".9"/><stop offset="1" stop-color="${sun}" stop-opacity="0"/></radialGradient></defs>
<rect width="400" height="400" fill="url(#s)"/>
<circle cx="${sunAt[0]}" cy="${sunAt[1]}" r="90" fill="url(#g)"/><circle cx="${sunAt[0]}" cy="${sunAt[1]}" r="24" fill="${sun}"/>
<path d="M0 250 L70 170 L130 225 L205 130 L285 225 L340 180 L400 240 V400 H0Z" fill="${far}"/>
<path d="M0 285 C80 235 150 290 230 258 S360 240 400 268 V400 H0Z" fill="${mid}"/>
<path d="M0 335 C90 300 190 345 270 318 S370 305 400 318 V400 H0Z" fill="${near}"/>${extra}</svg>`)}`

const DAY = scene({
  sky: ['#3f86c9', '#8fc1e6', '#f4e3c8'],
  sun: '#fff3cf',
  sunAt: [300, 90],
  far: '#6d86a3',
  mid: '#6fa35f',
  near: '#3f7546',
  extra:
    '<g><rect x="78" y="272" width="58" height="42" fill="#f3e6d3"/><path d="M70 274 L107 244 L144 274Z" fill="#c8503c"/><rect x="100" y="290" width="14" height="24" fill="#7a5238"/></g><g><rect x="308" y="268" width="8" height="38" fill="#6b4a32"/><circle cx="312" cy="252" r="26" fill="#4f8a45"/></g><g><circle cx="206" cy="292" r="9" fill="#e8b48e"/><path d="M194 336 q0-34 12-34 t12 34Z" fill="#e2a23b"/></g>',
})
const EVENING = scene({
  sky: ['#3b2a63', '#b1507a', '#f7a65e'],
  sun: '#ffe1a3',
  sunAt: [130, 190],
  far: '#5c3b6e',
  mid: '#3c3f78',
  near: '#252a55',
  extra:
    '<g><path d="M252 296 h62 l-12 16 h-40Z" fill="#f2e7da"/><path d="M280 292 V236 L312 290Z" fill="#fff6ea"/><path d="M276 292 V246 L254 290Z" fill="#f1c9a5"/></g>',
})

/** one moment of a transition: both shots in a box, every movement stopped at `t` */
function cell(t, transition, length) {
  const picture = (src, style) =>
    `<div class="shot" style="background-image:url(&quot;${src}&quot;);${style}"></div>`
  const at = Math.min(Math.max(t - HOLD, 0), length)
  const stopped = (name, ease) => `animation:${name} ${length}s ${ease} ${-at}s both paused;`
  if (transition.planned === 'dissolve') {
    return picture(DAY, '') + picture(EVENING, `opacity:${at / length}`)
  }
  if (transition.planned !== 'move') {
    const k = at / length
    const veil = transition.planned === 'dip-white' ? '#fff' : '#000'
    return `${picture(k < 0.5 ? DAY : EVENING, '')}<div class="shot" style="background:${veil};opacity:${1 - Math.abs(2 * k - 1)}"></div>`
  }
  const { in: into, out } = transition.move
  return (
    picture(DAY, out ? stopped(out.name, out.ease) : '') +
    picture(EVENING, stopped(into.name, into.ease))
  )
}

app
  .whenReady()
  .then(async () => {
    const { TRANSITIONS, SAMPLE, transitionId } = await import(
      pathToFileURL(join(ROOT, 'apps', 'video', 'host', 'library.mjs')).href
    )
    const work = mkdtempSync(join(tmpdir(), 'video-pictures-'))
    const window = new BrowserWindow({
      show: false,
      width: SIZE * COLUMNS,
      height: SIZE * 4,
      webPreferences: { offscreen: true },
    })
    await window.loadURL('about:blank')
    const cdp = window.webContents.debugger
    cdp.attach()
    const shoot = async (html, width, height) => {
      await window.webContents.executeJavaScript(
        `document.documentElement.innerHTML = ${JSON.stringify(html)}; Promise.all([...document.querySelectorAll('.shot')].map(() => new Promise((r) => setTimeout(r, 120))))`,
      )
      const { data } = await cdp.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale: 1 },
      })
      return Buffer.from(data, 'base64')
    }
    const ffmpeg = (...args) =>
      execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' })

    const sample = join(work, 'sample.png')
    const page = (body, rules = '') =>
      `<head><style>body{margin:0;background:#000}.cell{position:absolute;overflow:hidden;width:${SIZE}px;height:${SIZE}px}.shot{position:absolute;inset:0;background-size:cover;background-position:center}${rules}</style></head><body>${body}</body>`
    writeFileSync(
      sample,
      await shoot(
        page(
          `<div class="cell" style="left:0;top:0;width:360px;height:360px"><div class="shot" style="background-image:url(&quot;${DAY}&quot;)"></div></div>`,
        ),
        360,
        360,
      ),
    )
    mkdirSync(join(OUT, 'samples'), { recursive: true })
    ffmpeg('-i', sample, '-q:v', '3', join(OUT, SAMPLE))

    for (const transition of TRANSITIONS) {
      const length = transition.move?.in.secs ?? 0.8
      const frames = Math.round((length + 2 * HOLD) * FPS)
      const rows = Math.ceil(frames / COLUMNS)
      // lengths of the stage are the box's own here
      const inBox = (body) => body.replace(/(-?[\d.]+)v[wh]\b/g, '$1%')
      const rules = Object.values(transition.move ?? {})
        .map((half) => `@keyframes ${half.name} { ${inBox(half.body)} }`)
        .join(' ')
      const cells = Array.from({ length: frames }, (_, i) => {
        const spot = `left:${(i % COLUMNS) * SIZE}px;top:${Math.floor(i / COLUMNS) * SIZE}px`
        return `<div class="cell" style="${spot}">${cell(i / FPS, transition, length)}</div>`
      })
      const sheet = join(work, `${transition.slug}.png`)
      writeFileSync(sheet, await shoot(page(cells.join(''), rules), COLUMNS * SIZE, rows * SIZE))
      const dir = join(OUT, ...transitionId(transition).split('/'))
      mkdirSync(dir, { recursive: true })
      const split = `untile=${COLUMNS}x${rows},trim=end_frame=${frames},setpts=N/${FPS}/TB`
      const middle = Math.round((HOLD + length * 0.42) * FPS)
      ffmpeg(
        '-i',
        sheet,
        '-vf',
        `${split},select=eq(n\\,${middle})`,
        '-frames:v',
        '1',
        '-q:v',
        '4',
        join(dir, 'poster.jpg'),
      )
      ffmpeg(
        '-r',
        String(FPS),
        '-i',
        sheet,
        '-vf',
        `${split},format=yuv420p`,
        '-r',
        String(FPS),
        '-c:v',
        'libx264',
        '-preset',
        'veryslow',
        '-crf',
        '27',
        '-movflags',
        '+faststart',
        '-an',
        join(dir, 'preview.mp4'),
      )
      console.log(transition.slug)
    }
    rmSync(work, { recursive: true, force: true })
    app.exit(0)
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
