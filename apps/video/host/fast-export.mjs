/**
 * Export of a film to an MP4. Where the film is only cuts, captions and titles,
 * ffmpeg reads the footage from its files and encodes it once, with no page
 * drawing frames. Where it is more (effects, pages, moving captions, fades),
 * the film's own page draws each frame. The parts join without a second
 * encoding.
 *
 * What the film is, and whether a frame read straight is the frame the editor
 * shows, is told by the film's own page. That page is opened in hidden windows
 * of the app (`askShell('page')`), not in a separate browser: it says where
 * its clips are, draws two frames of each file to compare, and draws the
 * captions alone as pictures with alpha.
 */
/* global document, window -- the functions given to evaluate() run in the film's page */
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { frameDistance, isSameFrame } from './frame-check.mjs'
import { liftTitles, stripsOf } from './title-overlays.mjs'

const FILM = 'film.html'
/** the work folder beside the file being made: on its disk, so the last step is a rename */
const WORK_FOLDER = '.ieum-video-'
/** hidden windows that draw at once; each holds the film's page and its footage */
const DRAWING_WINDOWS = 2
/** seconds of film drawn into one part */
const DRAWN_SECONDS = 2
/** seconds of film read in one go: each clip in it is a file ffmpeg holds open, with its decoder */
const READ_SECONDS = 30
/** bits for each pixel of each frame, what the kit gives a chip's encoder */
const BITS_PER_PIXEL = 0.165
/** a page's picture (full range RGB) as video takes it; exact, for widths that are no multiple of 16 */
const DRAWN_TO_VIDEO =
  'scale=flags=accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv'
/** 8-bit 4:2:0 as every player takes it, its colors said to be BT.709 */
const PIXELS =
  'format=yuv420p,setsar=1,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709'

/** Takes away work folders an app that was killed left here, a day after. */
async function clearLeftovers(folder) {
  const ours = new RegExp(`^\\${WORK_FOLDER}[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)
  for (const name of await readdir(folder).catch(() => [])) {
    if (!ours.test(name)) continue
    const info = await stat(join(folder, name)).catch(() => null)
    if (info?.isDirectory() && Date.now() - info.mtimeMs > 86_400_000) {
      await rm(join(folder, name), { recursive: true, force: true }).catch(() => {})
    }
  }
}

/** Waits for every piece; the first that fails stops the others, and is thrown once they let go of their files. */
async function allOrStop(work, stopOthers) {
  let first
  await Promise.all(
    work.map((piece) =>
      Promise.resolve(piece).catch((error) => {
        first ??= { error }
        stopOthers()
      }),
    ),
  )
  if (first) throw first.error
}

/** Runs at most `limit` pieces of work at a time. */
function atMost(limit) {
  let running = 0
  const queue = []
  const next = () => {
    running--
    queue.shift()?.()
  }
  return async (work) => {
    if (running >= limit) await new Promise((go) => queue.push(go))
    running++
    try {
      return await work()
    } finally {
      next()
    }
  }
}

export function createFastExporter({ fromKit, askShell, trace = () => {} }) {
  let kit
  const comparing = atMost(3)
  const load = () =>
    (kit ??= Promise.all([
      fromKit('plugins/film/lib/direct.mjs'),
      fromKit('plugins/film/lib/host.mjs'),
      fromKit('plugins/film/lib/shared.mjs'),
      fromKit('plugins/film/lib/rate.mjs'),
      fromKit('plugins/film/server/project-settings.mjs'),
      fromKit('src/encoders.mjs'),
      fromKit('src/media-tools.mjs'),
      fromKit('plugins/film/lib/film-videos.mjs'),
      fromKit('src/seekable.mjs'),
      fromKit('plugins/film/lib/film-core.mjs'),
    ]).then(([direct, host, shared, rate, settings, encoders, media, videos, copies, core]) => ({
      ...direct,
      serve: host.serve,
      filmSound: shared.filmSound,
      exactRate: rate.exactRate,
      readProjectSettings: settings.readProjectSettings,
      ...encoders,
      mix: media.mix,
      ffmpeg: media.ffmpeg,
      filmGrades: videos.filmGrades,
      gradedCopies: copies.gradedCopies,
      gradeKey: copies.gradeKey,
      gradeRange: copies.gradeRange,
      readProjectFilm: core.readProjectFilm,
    })))

  /**
   * The footage under a filter, as copies with the filter in them (kept in the
   * project's cache, shared with the editor). They are made before a page opens:
   * a page that opens first changes over to a copy in the middle of drawing.
   * Returns where a clip's copy is, by its file, its color files and the part it plays.
   */
  async function filteredFootage(k, path, signal) {
    const grades = k.filmGrades(path, FILM)
    const copies = grades.length
      ? await k.gradedCopies(grades, path, {
          signal,
          failed: ({ file }) => {
            throw new Error(`the filter on ${basename(file)} could not be drawn`)
          },
        })
      : new Map()
    signal.throwIfAborted()
    const copyOf = (file, luts, time) => {
      const range = k.gradeRange(time)
      const key = k.gradeKey(file, luts, false, range)
      return copies.has(key) ? { key, file: copies.get(key), from: range?.from ?? 0 } : null
    }
    return { copies, copyOf }
  }

  /** The film's page in the hidden window, with the few calls the kit makes of a browser page. */
  async function openPage(url) {
    const page = await askShell('page.open', { url })
    const call = async (op, args) => {
      trace(`${op} ${op === 'page.evaluate' ? args.code.slice(0, 60).replace(/\s+/g, ' ') : ''}`)
      return askShell(op, { page: page.id, ...args })
    }
    const evaluate = (fn, arg) =>
      call('page.evaluate', {
        code: `(${typeof fn === 'function' ? fn.toString() : `() => (${fn})`})(${JSON.stringify(arg) ?? 'undefined'})`,
      })
    const inner = {
      evaluate,
      addStyleTag: async ({ content }) => {
        const id = `ieum-${randomUUID()}`
        await evaluate(
          ([name, css]) => {
            const style = document.createElement('style')
            style.id = name
            style.textContent = css
            document.head.append(style)
          },
          [id, content],
        )
        return { evaluate: () => evaluate((name) => document.getElementById(name)?.remove(), id) }
      },
    }
    return {
      meta: page.meta,
      page: inner,
      seek: (t) => call('page.seek', { t }),
      capture: async (how = {}) => Buffer.from(await call('page.capture', how), 'base64'),
      transparent: () => call('page.transparent', {}),
      close: () => call('page.close', {}),
    }
  }

  /** the encoder for a size and rate; trying the graphics chip takes seconds, so it is told once */
  const encoders = new Map()
  const encoderFor = (k, size, fps) => {
    const key = `${size.w}x${size.h}@${fps}`
    if (!encoders.has(key)) {
      const told = findEncoder(k, size, fps)
      told.catch(() => encoders.delete(key))
      encoders.set(key, told)
    }
    return encoders.get(key)
  }
  async function findEncoder(k, size, fps) {
    const have = await k.encoders()
    const encoder = await k.hardwareEncoder('h264', have, process.platform, size)
    const bits = Math.min(120e6, Math.max(2e6, size.w * size.h * fps * BITS_PER_PIXEL))
    const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
    if (encoder) {
      const quality = (await k.holdsQuality(encoder, size)) ? 'high' : undefined
      const format = k.chipDelivery(encoder, bits, { gop: fps * 2, quality }, tags)
      return { encoder, video: format.video }
    }
    // no chip: x264 where this ffmpeg has it (a GPL build), else the encoder Windows brings
    if (!have.has('libx264') && have.has('h264_mf')) {
      return {
        encoder: 'h264_mf',
        video: [
          '-c:v',
          'h264_mf',
          '-rate_control',
          'u_vbr',
          '-b:v',
          String(Math.round(bits)),
          ...tags,
        ],
      }
    }
    return {
      encoder: 'libx264',
      video: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', ...tags],
    }
  }

  /** The way of showing a file's tones in which every one of `frames` is the page's, or null. */
  async function toneOf(k, clip, frames, layers, rate) {
    const how = { size: layers.stage, rate, ground: layers.ground }
    /** how far the file's frame, shown in `tone` and asked for `early` seconds before, is from the page's */
    const distance = async ({ frame, plan, drawn }, tone, early = 0) => {
      const segments = plan.segments.map((s) => ({ ...s, tone, want: Math.max(0, s.want - early) }))
      const graph = k.straightGraph({ ...plan, segments }, how)
      const far = await comparing(() => frameDistance(graph, drawn, layers.stage))
      trace(
        `frame ${frame} ${tone}${early ? ` ${early.toFixed(3)}s early` : ''} ${JSON.stringify(far)}`,
      )
      return far
    }
    // the kit's other tones go through ffmpeg's quick RGB, which spoils such a width (frame-check.mjs)
    let tones = layers.stage.w % 16 ? ['none'] : k.tonesFor(clip.footage)
    for (const each of frames) {
      const same = []
      for (const tone of tones) {
        const far = await distance(each, tone)
        if (isSameFrame(far)) same.push({ tone, mean: far.mean })
        // the likeliest way comes first; another curve is plainly apart (mean 3.5 and more)
        if (same.length) break
      }
      // footage of an uneven rate (most phones): the page may still show the frame before the one
      // that is due. The look is the same then, and ffmpeg has the due one.
      for (const part of same.length || !tones.includes('none') ? [] : [0.5, 1]) {
        const far = await distance(each, 'none', part / rate.fps)
        if (isSameFrame(far)) same.push({ tone: 'none', mean: far.mean })
        if (same.length) break
      }
      tones = same.sort((a, b) => a.mean - b.mean).map((s) => s.tone)
    }
    return frames.length ? (tones[0] ?? null) : null
  }

  /**
   * Draws two frames of each file by the page and reads them straight. A file
   * whose frames differ in every way a screen may show its tones loses its
   * footage, and the film is then not exported this way.
   */
  async function checkFootage(k, film, layers, rate, duration, titles) {
    const bare = { ...layers, captions: { tracks: [], still: true } }
    const hidden = await film.page.addStyleTag({
      content: `${['[data-film-captions]', ...titles.map((id) => `[id=${JSON.stringify(id)}]`)].join()} { visibility: hidden !important; }`,
    })
    const files = Map.groupBy(
      layers.layers.filter((l) => l.footage),
      (l) => `${l.file}\n${l.fit}`,
    )
    // the page draws one frame at a time; the comparing is ffmpeg's and goes on beside it
    const checks = []
    for (const clips of files.values()) {
      const frames = []
      for (const share of [0.25, 0.75]) {
        const frame = Math.round((clips[0].at + (clips[0].end - clips[0].at) * share) * rate.fps)
        const plan = k.straightPlan(bare, frame, frame + 1, rate.fps, duration)
        if (plan?.files[0] !== clips[0].file) continue
        await film.seek(Math.min(frame / rate.fps, duration - 1e-4))
        frames.push({ frame, plan, drawn: await film.capture() })
      }
      checks.push(toneOf(k, clips[0], frames, layers, rate).then((tone) => ({ clips, tone })))
    }
    for (const { clips, tone } of await Promise.all(checks)) {
      for (const clip of clips) {
        if (tone) clip.footage.tone = tone
        else clip.footage = null
      }
    }
    await hidden.evaluate()
  }

  /** Frames [a, b) as the page draws them, encoded into `file`. */
  async function drawPart(k, page, { a, b }, file, { rate, duration, video, signal, onFrame }) {
    const { proc, done } = k.ffmpeg(
      [
        ...['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', `${rate.num}/${rate.den}`],
        ...['-i', 'pipe:0', '-vf', `${DRAWN_TO_VIDEO},${PIXELS}`, ...video, file],
      ],
      { input: true, signal },
    )
    // an encoder that stopped says why through `done`, not through its pipe
    proc.stdin.on('error', () => {})
    try {
      for (let frame = a; frame < b; frame++) {
        signal.throwIfAborted()
        await page.seek(Math.min(frame / rate.fps, duration - 1e-4))
        const drawn = await page.capture({ format: 'jpeg' })
        if (proc.exitCode !== null) break
        if (!proc.stdin.write(drawn)) {
          await Promise.race([new Promise((go) => proc.stdin.once('drain', go)), done])
        }
        onFrame()
      }
    } finally {
      proc.stdin.end()
    }
    await done
  }

  /**
   * Moving titles, a picture with alpha for each frame, in one file that the
   * kit lays over the footage as it lays a caption's. The pictures are put half
   * a frame early, on the part's clock: each is there when its frame is asked for.
   */
  async function drawStrip(k, page, strip, file, { rate, duration, signal, onFrame }) {
    const [[from, to]] = strip.runs
    const { proc, done } = k.ffmpeg(
      [
        ...['-f', 'image2pipe', '-c:v', 'png', '-framerate', `${rate.num}/${rate.den}`],
        ...[
          '-i',
          'pipe:0',
          '-c',
          'copy',
          '-output_ts_offset',
          String(Math.max(0, from - 0.5) / rate.fps),
        ],
        ...['-avoid_negative_ts', 'disabled', file],
      ],
      { input: true, signal },
    )
    proc.stdin.on('error', () => {})
    try {
      for (let frame = from; frame < to; frame++) {
        signal.throwIfAborted()
        await page.seek(Math.min((strip.a + frame) / rate.fps, duration - 1e-4))
        const drawn = await page.capture()
        if (proc.exitCode !== null) break
        if (!proc.stdin.write(drawn)) {
          await Promise.race([new Promise((go) => proc.stdin.once('drain', go)), done])
        }
        onFrame()
      }
    } finally {
      proc.stdin.end()
    }
    await done
  }

  const exports = new Map()
  /** Stops an export; what it wrote is taken away. */
  const cancel = ({ job }) => exports.get(job)?.abort()

  async function run(how) {
    const stop = new AbortController()
    exports.set(how.job, stop)
    try {
      return await exportFilm({ ...how, signal: stop.signal })
    } catch (error) {
      if (stop.signal.aborted) {
        throw Object.assign(new Error('the export was stopped'), { code: 'cancelled' })
      }
      throw error
    } finally {
      exports.delete(how.job)
    }
  }

  async function exportFilm({ path, out, onProgress, signal: stopped }) {
    const failed = new AbortController()
    const signal = AbortSignal.any([stopped, failed.signal])
    const started = Date.now()
    const steps = {}
    let last = started
    const step = (name) => {
      steps[name] = Date.now() - last
      trace(`${name} done`)
      last = Date.now()
    }
    trace('start')
    const k = await load()
    trace('kit loaded')
    await clearLeftovers(dirname(out))
    const work = join(dirname(out), `${WORK_FOLDER}${randomUUID()}`)
    const filtered = await filteredFootage(k, path, signal)
    step('filters')
    const site = await k.serve(path, {
      swap: (_file, query) => filtered.copies.get(query?.get('of-grade') ?? '') ?? null,
      grade: filtered.copyOf,
    })
    let film
    try {
      film = await openPage(`${site.url}/${FILM}`)
      step('open')
      const { duration, width, height } = film.meta
      if (!(duration > 0)) throw Object.assign(new Error('the film is empty'), { code: 'empty' })
      const rate = k.exactRate(readFps(await k.readProjectSettings(path)))
      const frames = Math.max(1, Math.round(duration * rate.fps))
      const size = { w: width, h: height }
      const chosen = encoderFor(k, size, rate.fps)
      chosen.catch(() => {})
      const layers = await k.layersOf(film, path, FILM, filtered.copyOf)
      const titles = layers
        ? liftTitles(layers, (await k.readProjectFilm(path)).value, rate.fps)
        : { ids: [], moving: () => false }
      if (layers) await checkFootage(k, film, layers, rate, duration, titles.ids)
      signal.throwIfAborted()
      const second = Math.max(1, Math.round(rate.fps))
      const runs = layers
        ? k.straightRuns(layers, 0, frames, rate.fps, duration, { grid: second, least: second })
        : [{ a: 0, b: frames, straight: false }]
      const parts = runs.flatMap((run) => {
        const length = (run.straight ? READ_SECONDS : DRAWN_SECONDS) * second
        return Array.from({ length: Math.ceil((run.b - run.a) / length) }, (_, i) => {
          const a = run.a + i * length
          const b = Math.min(run.b, a + length)
          return {
            a,
            b,
            plan: run.straight ? k.straightPlan(layers, a, b, rate.fps, duration) : null,
          }
        })
      })
      step('check')

      await mkdir(work, { recursive: true })
      const pictures = new Map()
      const strips = []
      for (const { a, plan } of parts) {
        if (!plan?.overlays.length) continue
        const laid = stripsOf(plan.overlays, a, titles.moving)
        plan.overlays = laid.overlays
        strips.push(...laid.strips.map((strip) => ({ ...strip, a })))
      }
      const made = new Map()
      // a picture over the footage is about the work of a frame, and there are few of them
      const pictured = strips.reduce((n, { runs: [[from, to]] }) => n + to - from, 0)
      const told = () => {
        let all = 0
        for (const n of made.values()) all += n
        onProgress(Math.min(0.98, all / (frames + pictured)))
      }
      if (parts.some(({ plan }) => plan?.overlays.length)) {
        await k.captionsAlone(film)
        await film.page.evaluate((ids) => {
          for (const clip of window.__filmEditor.stage.clips()) {
            if (ids.includes(clip.id)) clip.hidden = false
          }
        }, titles.ids)
        await film.transparent()
        for (const strip of strips) {
          const file = join(work, `strip-${pictures.size}.nut`)
          await drawStrip(k, film, strip, file, {
            rate,
            duration,
            signal,
            onFrame: () => {
              made.set('strips', (made.get('strips') ?? 0) + 1)
              told()
            },
          })
          pictures.set(strip.key, file)
        }
        for (const { key, at } of parts.flatMap(({ plan }) => plan?.overlays ?? [])) {
          if (pictures.has(key)) continue
          signal.throwIfAborted()
          await film.seek(Math.min(at / rate.fps, duration - 1e-4))
          const file = join(work, `caption-${pictures.size}.png`)
          await writeFile(file, await film.capture())
          pictures.set(key, file)
        }
      }
      step('captions')

      const { encoder, video } = await chosen
      step('encoder')
      const clips = await k.filmSound({ film, root: path, entry: FILM }, 0, signal)
      const length = frames / rate.fps
      for (const [i, part] of parts.entries()) part.file = join(work, `part-${i}.mp4`)
      const straightParts = async () => {
        for (const part of parts.filter((p) => p.plan)) {
          await k.straight(part.plan, part.file, {
            size,
            rate,
            ground: layers.ground,
            format: { video, pix: PIXELS },
            pictures,
            signal,
            onFrames: (n) => {
              made.set(part, n)
              told()
            },
          })
        }
      }
      const drawn = parts.filter((p) => !p.plan)
      const drawingWindow = async () => {
        if (!drawn.length) return
        const page = await openPage(`${site.url}/${FILM}`)
        try {
          for (let part = drawn.shift(); part; part = drawn.shift()) {
            made.set(part, 0)
            const onFrame = () => {
              made.set(part, made.get(part) + 1)
              told()
            }
            await drawPart(k, page, part, part.file, { rate, duration, video, signal, onFrame })
          }
        } finally {
          await page.close().catch(() => {})
        }
      }
      const drawnFrames = drawn.reduce((n, p) => n + p.b - p.a, 0)
      const sound = join(work, 'sound.m4a')
      await allOrStop(
        [
          straightParts(),
          ...Array.from({ length: Math.min(DRAWING_WINDOWS, drawn.length) }, drawingWindow),
          clips.length
            ? k.mix(clips, length, sound, ['-c:a', 'aac', '-b:a', '192k'], { limit: true, signal })
            : null,
        ],
        () => failed.abort(),
      )
      step('encode')
      const list = join(work, 'parts.txt')
      await writeFile(list, parts.map((p) => `file '${basename(p.file)}'\n`).join(''))
      const whole = join(work, 'film.mp4')
      await k.ffmpeg([
        ...['-f', 'concat', '-safe', '0', '-i', list, ...(clips.length ? ['-i', sound] : [])],
        ...['-c', 'copy', '-movflags', '+faststart', whole],
      ]).done
      await rename(whole, out)
      step('join')
      onProgress(1)
      return {
        out,
        frames,
        drawn: drawnFrames,
        encoder,
        captions: pictures.size,
        ms: Date.now() - started,
        steps,
      }
    } finally {
      await film?.close().catch(() => {})
      await Promise.resolve(site.close()).catch(() => {})
      // a stopped encoder lets go of its file a moment after it is told to; a
      // folder that stays even so is cleared a day later, and spoils no export
      await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(
        (error) => trace(`left ${work}: ${error.message}`),
      )
    }
  }
  return { run, cancel }
}

const readFps = (settings) => (settings?.fps > 0 ? settings.fps : 30)
