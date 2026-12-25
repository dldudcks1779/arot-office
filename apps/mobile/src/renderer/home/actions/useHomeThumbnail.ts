/**
 * Lazy, concurrency-bounded document thumbnail loader for Home and Folder lists.
 *
 * Only requests thumbnails for rows that intersect the viewport (or immediately when
 * `IntersectionObserver` is unavailable). Downscales oversized image thumbnails via an
 * offscreen canvas when available and enforces both an entry-count cap (120) and a byte
 * budget (8 MiB) on the in-memory LRU cache to prevent OOM on low-RAM mobile devices.
 */
import { useEffect, useState, type RefObject } from 'react'
import {
  getHomeThumbnail,
  type FileRef,
  type ThumbnailPayload,
} from '@genoffice/mobile-bridge/home'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'

const MAX_CONCURRENT = 3
const MAX_MEMORY_CACHE_ENTRIES = 120
const MAX_MEMORY_CACHE_BYTES = 8 * 1024 * 1024
const DOWNSCALE_THRESHOLD_CHARS = 180_000
const DEFAULT_THUMB_MAX_PX = 320

/** A preview; `faint` when the list's small picture of it would look like blank paper. */
export type HomeThumbnail = ThumbnailPayload & { readonly faint?: boolean }

type PaperLook = 'blank' | 'faint' | 'clear'

/** The list's picture, CSS px (`.home-act-thumb` in homeFrame.css), sampled this much finer. */
const LIST_THUMB_WIDTH = 34
const LIST_THUMB_HEIGHT = 44
const LOOK_OVERSAMPLE = 4
/** Brightness (0 to 255) from which a point is bare paper, and under which it shows ink. */
const PAPER_LEVEL = 250
const INK_LEVEL = 240
const MIN_INKED_SHARE = 0.02

const NONE_THUMB: HomeThumbnail = { kind: 'none' }

interface CacheEntry {
  readonly payload: HomeThumbnail
  readonly approxBytes: number
}

const memoryCache = new Map<string, CacheEntry>()
let memoryCacheBytes = 0
const inFlight = new Map<string, Promise<HomeThumbnail>>()
const queue: Array<() => void> = []
let activeCount = 0

function payloadByteSize(payload: ThumbnailPayload): number {
  if (payload.kind === 'image') return payload.dataBase64.length * 2
  if (payload.kind === 'text') return ((payload.title?.length ?? 0) + payload.snippet.length) * 2
  return 64
}

function pumpQueue(): void {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const next = queue.shift()
    if (!next) break
    activeCount += 1
    next()
  }
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    queue.push(() => {
      task()
        .then(resolve, reject)
        .finally(() => {
          activeCount = Math.max(0, activeCount - 1)
          pumpQueue()
        })
    })
    pumpQueue()
  })
}

function remember(key: string, payload: HomeThumbnail): void {
  const existing = memoryCache.get(key)
  if (existing) {
    memoryCacheBytes = Math.max(0, memoryCacheBytes - existing.approxBytes)
    memoryCache.delete(key)
  }
  const approxBytes = payloadByteSize(payload)
  if (approxBytes > MAX_MEMORY_CACHE_BYTES / 2) {
    // Do not pin a single huge unscaled image in the JS LRU cache.
    return
  }
  memoryCache.set(key, { payload, approxBytes })
  memoryCacheBytes += approxBytes
  while (memoryCache.size > MAX_MEMORY_CACHE_ENTRIES || memoryCacheBytes > MAX_MEMORY_CACHE_BYTES) {
    const oldestKey = memoryCache.keys().next().value
    if (oldestKey === undefined) break
    const oldest = memoryCache.get(oldestKey)
    if (oldest) memoryCacheBytes = Math.max(0, memoryCacheBytes - oldest.approxBytes)
    memoryCache.delete(oldestKey)
  }
}

/**
 * Judges a preview as the list shows it. Many files carry a preview that is blank paper: Hangul
 * writes one for a page it has not drawn, and a slide template keeps its own empty one. A page
 * with a line or two on it is hardly more at 34px. Ordinary pages leave 13% of the paper or more
 * below `INK_LEVEL` at this size, near-empty ones under 2% (measured on the fixtures).
 */
export function paperLook(rgba: Uint8ClampedArray, width: number): PaperLook {
  const height = rgba.length / 4 / width
  const columns = width / LOOK_OVERSAMPLE
  const rows = height / LOOK_OVERSAMPLE
  let inked = 0
  let darkest = 255
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let sum = 0
      for (let dy = 0; dy < LOOK_OVERSAMPLE; dy += 1) {
        for (let dx = 0; dx < LOOK_OVERSAMPLE; dx += 1) {
          const at = ((row * LOOK_OVERSAMPLE + dy) * width + column * LOOK_OVERSAMPLE + dx) * 4
          sum += 0.299 * rgba[at]! + 0.587 * rgba[at + 1]! + 0.114 * rgba[at + 2]!
        }
      }
      const level = sum / (LOOK_OVERSAMPLE * LOOK_OVERSAMPLE)
      darkest = Math.min(darkest, level)
      if (level < INK_LEVEL) inked += 1
    }
  }
  if (darkest >= PAPER_LEVEL) return 'blank'
  return inked < rows * columns * MIN_INKED_SHARE ? 'faint' : 'clear'
}

/** The preview drawn as the list crops it (the whole width, from the top) and judged. */
function lookOf(canvas: HTMLCanvasElement, img: HTMLImageElement, nw: number, nh: number) {
  const width = LIST_THUMB_WIDTH * LOOK_OVERSAMPLE
  const height = LIST_THUMB_HEIGHT * LOOK_OVERSAMPLE
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 'clear'
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  const scale = Math.max(width / nw, height / nh)
  ctx.drawImage(img, (width - nw * scale) / 2, 0, nw * scale, nh * scale)
  return paperLook(ctx.getImageData(0, 0, width, height).data, width)
}

/**
 * Leaves out a preview that shows nothing, marks one that shows nothing at the list's size, and
 * downscales oversized photos/covers to `<= DEFAULT_THUMB_MAX_PX` JPEG before caching.
 */
async function prepareImagePayload(payload: ThumbnailPayload): Promise<HomeThumbnail> {
  if (payload.kind !== 'image' || typeof document === 'undefined') return payload
  const canvas = document.createElement('canvas')
  if (!canvas.getContext('2d')) return payload
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('thumbnail decode failed'))
      el.src = `data:${payload.mime};base64,${payload.dataBase64}`
    })
    const nw = Math.max(1, img.naturalWidth || DEFAULT_THUMB_MAX_PX)
    const nh = Math.max(1, img.naturalHeight || DEFAULT_THUMB_MAX_PX)
    const look = lookOf(document.createElement('canvas'), img, nw, nh)
    if (look === 'blank') return NONE_THUMB
    const faint = look === 'faint' ? { faint: true } : {}
    if (payload.dataBase64.length <= DOWNSCALE_THRESHOLD_CHARS) return { ...payload, ...faint }
    const scale = Math.min(1, DEFAULT_THUMB_MAX_PX / Math.max(nw, nh))
    const outW = Math.max(1, Math.round(nw * scale))
    const outH = Math.max(1, Math.round(nh * scale))
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) return { ...payload, ...faint }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, outW, outH)
    ctx.drawImage(img, 0, 0, outW, outH)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8)
    const comma = dataUrl.indexOf(',')
    if (comma < 0) return { ...payload, ...faint }
    return {
      kind: 'image',
      mime: 'image/jpeg',
      dataBase64: dataUrl.slice(comma + 1),
      ...faint,
    }
  } catch {
    return payload
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/** Drops cached thumbnails from memory (used after file delete/rename or in tests). */
export function clearHomeThumbnailMemoryCache(): void {
  memoryCache.clear()
  memoryCacheBytes = 0
}

function fetchThumbnailDeduped(
  client: MobileClient,
  fileRef: FileRef,
  cacheKey: string,
): Promise<HomeThumbnail> {
  const cached = memoryCache.get(cacheKey)
  if (cached) return Promise.resolve(cached.payload)

  const running = inFlight.get(cacheKey)
  if (running) return running

  const promise = enqueue(() =>
    getHomeThumbnail(client, fileRef, DEFAULT_THUMB_MAX_PX).catch(() => NONE_THUMB),
  )
    .then(prepareImagePayload)
    .then((payload) => {
      remember(cacheKey, payload)
      return payload
    })
    .finally(() => {
      inFlight.delete(cacheKey)
    })

  inFlight.set(cacheKey, promise)
  return promise
}

export function useHomeThumbnail(
  client: MobileClient | null | undefined,
  fileRef: FileRef,
  cacheKey: string,
  targetRef: RefObject<HTMLElement | null>,
): HomeThumbnail {
  const [thumb, setThumb] = useState<HomeThumbnail>(
    () => (client ? memoryCache.get(cacheKey)?.payload : undefined) ?? NONE_THUMB,
  )
  const [visible, setVisible] = useState<boolean>(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (!client) {
      setThumb(NONE_THUMB)
      return
    }
    const cached = memoryCache.get(cacheKey)
    if (cached) {
      setThumb(cached.payload)
      return
    }
    setThumb(NONE_THUMB)
  }, [client, cacheKey])

  useEffect(() => {
    if (!client || visible) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const el = targetRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '120px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [client, visible, targetRef])

  useEffect(() => {
    if (!client || !visible) return
    const cached = memoryCache.get(cacheKey)
    if (cached) {
      setThumb(cached.payload)
      return
    }
    let alive = true
    void fetchThumbnailDeduped(client, fileRef, cacheKey).then((payload) => {
      if (alive) setThumb(payload)
    })
    return () => {
      alive = false
    }
  }, [client, visible, cacheKey, fileRef])

  return thumb
}
