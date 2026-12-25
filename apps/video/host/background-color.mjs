/**
 * The color of a plain background, read from the picture: what most of the
 * frame's edge is, its upper part alone, since a person stands in the lower.
 */
import { execFile } from 'node:child_process'

const W = 64
const H = 36
/** colors this close are one, in levels of 255 */
const STEP = 24

/** the pixels (r, g, b) of a W x H picture to its color as #rrggbb, or null when the edge is of many colors */
export function edgeColor(pixels) {
  const groups = new Map()
  let count = 0
  for (let y = 0; y < (H * 2) / 3; y++) {
    for (let x = 0; x < W; x++) {
      if (y >= 4 && x >= 5 && x < W - 5) continue
      const rgb = [...pixels.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)]
      // by its color more than by its light: a cloth is darker toward its corners
      const sum = Math.max(1, rgb[0] + rgb[1] + rgb[2])
      const key = rgb.map((v) => Math.round((v / sum) * (255 / STEP))).join()
      const group = groups.get(key) ?? groups.set(key, []).get(key)
      group.push(rgb)
      count++
    }
  }
  const most = [...groups.values()].sort((a, b) => b.length - a.length)[0]
  if (!most || most.length < count / 3) return null
  const middle = (i) => most.map((rgb) => rgb[i]).sort((a, b) => a - b)[most.length >> 1]
  return `#${[0, 1, 2].map((i) => middle(i).toString(16).padStart(2, '0')).join('')}`
}

/** The background color of a video or picture file at a second of it, or null. */
export function backgroundColor(file, second) {
  const args = [
    ...['-hide_banner', '-nostdin', '-loglevel', 'error', '-ss', String(Math.max(0, second))],
    ...['-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=area,format=rgb24`],
    ...['-f', 'rawvideo', 'pipe:1'],
  ]
  return new Promise((resolve) => {
    execFile(
      'ffmpeg',
      args,
      { encoding: 'buffer', windowsHide: true, timeout: 5000 },
      (error, out) => resolve(!error && out.length === W * H * 3 ? edgeColor(out) : null),
    )
  })
}
