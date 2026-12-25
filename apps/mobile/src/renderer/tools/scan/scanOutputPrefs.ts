/**
 * Device-local scan output preferences, recent-name numbering, and file-size estimation
 * (spec sections 6.5 and 14).
 *
 * Stored in WebView `localStorage` (one setting per device, matching mobile editor prefs in
 * `editors/pdf/features/annot/prefs.ts` and `shell/layoutMemory.ts`) so shared prefs files
 * owned by other tracks remain untouched.
 */
import type { ScanDraftPage, ScanLook, ScanQuality } from '@genoffice/mobile-bridge/scan'
import { SCAN_PDF_PAPERS, type ScanOutputFormat, type ScanPdfPaper } from './scanEngine'

export const SCAN_OUTPUT_PREFS_KEY = 'ieum.mobile.scan.outputPrefs'

export interface ScanOutputPrefs {
  readonly format: ScanOutputFormat
  readonly paper: ScanPdfPaper
  readonly quality: ScanQuality
  readonly ocrEnabled: boolean
}

export const DEFAULT_SCAN_OUTPUT_PREFS: ScanOutputPrefs = {
  format: 'pdf',
  paper: 'A4',
  quality: 'original',
  ocrEnabled: true,
}

const VALID_FORMATS: readonly ScanOutputFormat[] = ['pdf', 'jpeg', 'txt', 'md']
const VALID_QUALITIES: readonly ScanQuality[] = ['original', 'balanced', 'compact']

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function loadScanOutputPrefs(storage: Storage | null = defaultStorage()): ScanOutputPrefs {
  if (!storage) return DEFAULT_SCAN_OUTPUT_PREFS
  try {
    const raw = storage.getItem(SCAN_OUTPUT_PREFS_KEY)
    if (!raw) return DEFAULT_SCAN_OUTPUT_PREFS
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SCAN_OUTPUT_PREFS
    const rec = parsed as Record<string, unknown>
    const format = (VALID_FORMATS as readonly unknown[]).includes(rec.format)
      ? (rec.format as ScanOutputFormat)
      : DEFAULT_SCAN_OUTPUT_PREFS.format
    const paper = (SCAN_PDF_PAPERS as readonly unknown[]).includes(rec.paper)
      ? (rec.paper as ScanPdfPaper)
      : DEFAULT_SCAN_OUTPUT_PREFS.paper
    const quality = (VALID_QUALITIES as readonly unknown[]).includes(rec.quality)
      ? (rec.quality as ScanQuality)
      : DEFAULT_SCAN_OUTPUT_PREFS.quality
    const ocrEnabled =
      typeof rec.ocrEnabled === 'boolean' ? rec.ocrEnabled : DEFAULT_SCAN_OUTPUT_PREFS.ocrEnabled
    return { format, paper, quality, ocrEnabled }
  } catch {
    return DEFAULT_SCAN_OUTPUT_PREFS
  }
}

export function saveScanOutputPrefs(
  prefs: ScanOutputPrefs,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(SCAN_OUTPUT_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage full or unavailable: keep the selection in memory for this session.
  }
}

/** Splits a name into its base stem and an optional trailing positive integer (e.g. "Note 3"). */
function splitTrailingNumber(raw: string): { readonly stem: string; readonly num: number } {
  const trimmed = raw.trim()
  const match = /^(.*\S)\s+(\d+)$/.exec(trimmed)
  if (!match) return { stem: trimmed, num: 1 }
  const parsed = Number.parseInt(match[2]!, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { stem: trimmed, num: 1 }
  }
  return { stem: match[1]!.trim(), num: parsed }
}

/**
 * Produces the next numbered name when tapping a recent-name chip (spec section 6.5):
 * inspects `recentNames` for the same base stem and returns `<stem> <max + 1>`.
 */
export function nextNumberedScanName(chipName: string, recentNames: readonly string[]): string {
  const { stem, num: chipNum } = splitTrailingNumber(chipName)
  if (!stem) return chipName.trim()
  let maxNum = chipNum
  for (const entry of recentNames) {
    const clean = entry.trim()
    if (!clean) continue
    if (clean === stem) {
      if (maxNum < 1) maxNum = 1
      continue
    }
    const parts = splitTrailingNumber(clean)
    if (parts.stem === stem && parts.num > maxNum) {
      maxNum = parts.num
    }
  }
  return `${stem} ${maxNum + 1}`
}

// Tunable quality estimation constants (spec section 14).
const QUALITY_CAP_PX: Readonly<Record<ScanQuality, number | null>> = {
  original: null,
  balanced: 2400,
  compact: 1600,
}

const QUALITY_BPP: Readonly<Record<ScanQuality, number>> = {
  original: 0.26,
  balanced: 0.14,
  compact: 0.08,
}

const LOOK_SIZE_FACTOR: Readonly<Record<ScanLook, number>> = {
  original: 1.0,
  clear: 0.85,
  gray: 0.7,
  bw: 0.45,
}

const MIN_PAGE_ESTIMATE_BYTES = 12 * 1024

/**
 * Estimates total output size in bytes for the chosen quality (spec sections 6.5 and 14).
 * Respects per-page dimensions, quality downscale caps (never upscaling), and page look.
 */
export function estimateScanOutputBytes(
  pages: readonly ScanDraftPage[],
  format: ScanOutputFormat,
  quality: ScanQuality,
  ocrEnabled: boolean,
): number {
  const readable = pages.filter((p) => !p.damaged)
  if (readable.length === 0) return 0

  const cap = QUALITY_CAP_PX[quality]
  const bpp = QUALITY_BPP[quality]
  let total = 0

  for (const page of readable) {
    const w = Math.max(1, page.width || 1240)
    const h = Math.max(1, page.height || 1754)
    const longSide = Math.max(w, h)
    const scale = cap !== null && longSide > cap ? cap / longSide : 1
    const effW = Math.round(w * scale)
    const effH = Math.round(h * scale)
    const lookFactor = LOOK_SIZE_FACTOR[page.settings.look] ?? 1
    const pageBytes = Math.max(MIN_PAGE_ESTIMATE_BYTES, Math.round(effW * effH * bpp * lookFactor))
    total += pageBytes
  }

  if (format === 'pdf') {
    total += 4096 + readable.length * 1024
    if (ocrEnabled) total += readable.length * 4096
  }
  return total
}
