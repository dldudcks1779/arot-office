/**
 * Whether a frame ffmpeg reads straight from its file is the frame the
 * editor's page draws. Both go through the same RGB, so colors a screen cannot
 * show are cut alike, and are then compared twice:
 *
 * - brightness pixel by pixel, averaged over 8 x 8 blocks: another frame of
 *   moving footage, a rounded corner, a dimmed or brightened picture
 * - color as the averages of 16 x 16 blocks: a tint. A pixel by pixel look at
 *   color would only tell how each side spreads the file's half-size color
 *   over the pixels, which differs on finely colored footage and is no
 *   difference of picture.
 */
import { spawn } from 'node:child_process'

/**
 * Levels of 255. Frames that are the same came to at most block 3, mean 1.2,
 * tintBlock 4 and tint 0.6; a 5% warmer picture to tintBlock 7 and tint 1.1.
 */
export const LIMITS = { block: 24, mean: 1.8, tintBlock: 6, tint: 0.9 }

/**
 * ffmpeg's quick way from video to RGB leaves the last columns black when the
 * width is no multiple of 16 (an upright 1080 x 1920); the exact way does not.
 */
const SAFE_RGB = 'scale=flags=accurate_rnd+full_chroma_int'

/**
 * @param {{ inputs: string[], graph: string, count: number }} straight the kit's graph for one frame, ending in `[film]`
 * @param {Buffer} drawn the page's frame, a PNG of the stage
 * @param {{ w: number, h: number }} stage
 * @returns {Promise<{ block: number, mean: number, tintBlock: number, tint: number } | null>} null when it could not be told
 */
export function frameDistance({ inputs, graph, count }, drawn, stage) {
  const w = Math.ceil(stage.w / 16) * 2
  const h = Math.ceil(stage.h / 16) * 2
  const asVideo = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,split'
  const blocks = `scale=${w}:${h}:flags=area`
  const filter = [
    graph,
    `[film]${SAFE_RGB}:in_color_matrix=bt709:in_range=tv,format=gbrp,${asVideo}[s1][s2]`,
    `[${count}:v]scale=${stage.w}:${stage.h},format=gbrp,${asVideo}[d1][d2]`,
    `[s1][d1]blend=all_mode=difference,${blocks}[pixels]`,
    `[s2]${blocks}[s3]`,
    `[d2]${blocks}[d3]`,
    '[s3][d3]blend=all_mode=difference[areas]',
    '[pixels][areas]vstack[out]',
  ].join(';')
  return new Promise((resolve) => {
    const child = spawn(
      'ffmpeg',
      [
        ...['-hide_banner', '-nostdin', '-loglevel', 'error', ...inputs],
        ...['-f', 'image2pipe', '-c:v', 'png', '-i', 'pipe:0', '-filter_complex', filter],
        ...['-map', '[out]', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', 'pipe:1'],
      ],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
    )
    const out = []
    child.stdout.on('data', (chunk) => out.push(chunk))
    child.on('error', () => resolve(null))
    child.on('close', (code) => {
      const bytes = Buffer.concat(out)
      if (code !== 0 || bytes.length !== w * h * 2 * 1.5) return resolve(null)
      const of = (part) => ({
        most: part.reduce((a, b) => Math.max(a, b), 0),
        mean: part.reduce((a, b) => a + b, 0) / part.length,
      })
      const light = of(bytes.subarray(0, w * h))
      // each color plane holds the pixel half, then the block half
      const plane = (w * h) / 2
      const color = [0, 1].map((i) => {
        const start = w * h * 2 + i * plane
        return of(bytes.subarray(start + plane / 2, start + plane))
      })
      resolve({
        block: light.most,
        mean: light.mean,
        tintBlock: Math.max(color[0].most, color[1].most),
        tint: Math.max(color[0].mean, color[1].mean),
      })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(drawn)
  })
}

export const isSameFrame = (d) => !!d && Object.keys(LIMITS).every((key) => d[key] < LIMITS[key])
