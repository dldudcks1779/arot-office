/**
 * The film's own page in a hidden window of the app: what an export asks where
 * the clips are and has the captions drawn by, in place of a browser of its
 * own. It is driven over the DevTools protocol, so the stage has the film's
 * size whatever the window's is, and captions can be taken on nothing.
 */
import { BrowserWindow } from 'electron'
import type { Session } from 'electron'

interface FilmMeta {
  duration: number
  width: number
  height: number
  sounds: unknown[]
}

const LOAD_MS = 60_000
const pages = new Map<number, { window: BrowserWindow; meta: FilmMeta }>()
let nextPage = 1

/** Runs in the page: waits until the film is loaded and says what it is. */
const READ_META = `(async () => {
  for (const until = Date.now() + 10000; !(window.film && typeof window.film.frame === 'function'); ) {
    if (Date.now() > until) throw new Error('the film page did not start')
    await new Promise((r) => setTimeout(r, 50))
  }
  const film = window.film
  await (typeof film.ready === 'function' ? film.ready() : film.ready)
  await document.fonts?.ready
  return { duration: film.duration, width: film.width, height: film.height, sounds: window.__filmSounds?.() ?? [] }
})()`

/** Runs in the page: draws second `t`, and answers once its videos show that frame. */
const seekScript = (t: number): string => `(async () => {
  await window.film.frame(${JSON.stringify(t)})
  await document.fonts?.ready
  const until = Date.now() + 5000
  const late = () => [...document.querySelectorAll('video')].some((v) =>
    v.networkState !== v.NETWORK_EMPTY && v.checkVisibility?.({ visibilityProperty: true }) !== false && (v.seeking || v.readyState < 2))
  while (late() && Date.now() < until) await new Promise((r) => setTimeout(r, 10))
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
})()`

async function inTime<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took too long`)), LOAD_MS)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

async function open(url: string, session: Session): Promise<{ id: number; meta: FilmMeta }> {
  const window = new BrowserWindow({
    show: false,
    width: 1920,
    height: 1080,
    webPreferences: {
      session,
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  try {
    const contents = window.webContents
    contents.setAudioMuted(true)
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    // a window that has loaded nothing has no page to answer the protocol
    await contents.loadURL('about:blank')
    contents.debugger.attach('1.3')
    await contents.debugger.sendCommand('Page.enable')
    // an exact host: every frame asked for is drawn as an export draws it
    await contents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(window, '__filmExact', { value: true })",
    })
    await inTime(contents.loadURL(url), 'opening the film')
    const meta = (await inTime(
      contents.executeJavaScript(READ_META),
      'loading the film',
    )) as FilmMeta
    await contents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: meta.width,
      height: meta.height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const id = nextPage++
    pages.set(id, { window, meta })
    return { id, meta }
  } catch (error) {
    window.destroy()
    throw error
  }
}

/** Answers one request of the editor's server about a film page. */
export async function filmPageRequest(
  op: string,
  args: Record<string, unknown>,
  session: Session,
): Promise<unknown> {
  if (op === 'page.open') return open(String(args.url), session)
  const page = pages.get(Number(args.page))
  if (!page || page.window.isDestroyed()) throw new Error('the film page is closed')
  const contents = page.window.webContents
  switch (op) {
    case 'page.evaluate':
      return inTime(contents.executeJavaScript(String(args.code)), 'reading the film')
    case 'page.seek':
      return inTime(contents.executeJavaScript(seekScript(Number(args.t))), 'drawing a frame')
    case 'page.transparent':
      await contents.debugger.sendCommand('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      })
      return null
    case 'page.capture': {
      const { width, height } = page.meta
      const shot = (await inTime(
        contents.debugger.sendCommand('Page.captureScreenshot', {
          // a frame on its way to the encoder, or a picture that keeps its alpha
          ...(args.format === 'jpeg' ? { format: 'jpeg', quality: 95 } : { format: 'png' }),
          optimizeForSpeed: true,
          fromSurface: true,
          clip: { x: 0, y: 0, width, height, scale: 1 },
        }),
        'taking a picture',
      )) as { data: string }
      return shot.data
    }
    case 'page.close':
      pages.delete(Number(args.page))
      page.window.destroy()
      return null
    default:
      throw new Error(`unknown request ${op}`)
  }
}

export function closeFilmPages(): void {
  for (const { window } of pages.values()) if (!window.isDestroyed()) window.destroy()
  pages.clear()
}
