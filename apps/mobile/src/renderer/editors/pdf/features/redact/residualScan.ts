// Proactive residual-channel scanner (Q2): inspects document /Info metadata,
// XMP metadata, /Outlines bookmark titles, and /EmbeddedFiles attachments via
// PDF.js so the confirmation sheet can warn accurately about text that area
// redaction does not remove (while preserving PC byte parity).
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { foldCase } from '@genoffice/ui'

export type ResidualChannelKind =
  'title' | 'author' | 'subject' | 'keywords' | 'creator' | 'producer' | 'xmp' | 'outline'

export interface ResidualMatch {
  readonly channel: ResidualChannelKind
  readonly term: string
  readonly sample: string
}

export interface ResidualScanReport {
  readonly matches: readonly ResidualMatch[]
  readonly attachmentCount: number
  readonly attachmentNames: readonly string[]
}

export interface ResidualSources {
  readonly info?: Readonly<Record<string, unknown>> | null
  readonly xmpRaw?: string | null
  readonly outlineTitles?: readonly string[]
  readonly attachmentNames?: readonly string[]
}

const INFO_FIELDS: readonly [string, ResidualChannelKind][] = [
  ['Title', 'title'],
  ['Author', 'author'],
  ['Subject', 'subject'],
  ['Keywords', 'keywords'],
  ['Creator', 'creator'],
  ['Producer', 'producer'],
]

function flattenOutlineTitles(
  items: readonly { title?: string; items?: unknown[] }[] | null | undefined,
): string[] {
  if (!Array.isArray(items)) return []
  const out: string[] = []
  const walk = (list: readonly { title?: string; items?: unknown[] }[]) => {
    for (const node of list) {
      if (typeof node.title === 'string' && node.title.trim()) {
        out.push(node.title.trim())
      }
      if (Array.isArray(node.items) && node.items.length > 0) {
        walk(node.items as readonly { title?: string; items?: unknown[] }[])
      }
    }
  }
  walk(items)
  return out
}

/** Pure matcher: checks `terms` against document info, XMP, outline titles, and attachments. */
export function findResidualMatches(
  sources: ResidualSources,
  terms: readonly string[],
): ResidualScanReport {
  const cleanTerms: { raw: string; folded: string }[] = []
  const seenTerm = new Set<string>()
  for (const term of terms) {
    const trimmed = term.trim()
    if (!trimmed) continue
    const folded = foldCase(trimmed)
    if (seenTerm.has(folded)) continue
    seenTerm.add(folded)
    cleanTerms.push({ raw: trimmed, folded })
  }

  const matches: ResidualMatch[] = []
  const seenMatch = new Set<string>()
  const push = (channel: ResidualChannelKind, term: string, sample: string) => {
    const key = `${channel}:${foldCase(term)}`
    if (seenMatch.has(key)) return
    seenMatch.add(key)
    matches.push({ channel, term, sample })
  }

  const info = sources.info ?? null
  if (info && cleanTerms.length > 0) {
    for (const [field, channel] of INFO_FIELDS) {
      const value = info[field]
      if (typeof value !== 'string' || !value.trim()) continue
      const foldedVal = foldCase(value)
      for (const t of cleanTerms) {
        if (foldedVal.includes(t.folded)) push(channel, t.raw, value.trim())
      }
    }
  }

  if (sources.xmpRaw && cleanTerms.length > 0) {
    const foldedXmp = foldCase(sources.xmpRaw)
    for (const t of cleanTerms) {
      if (foldedXmp.includes(t.folded)) push('xmp', t.raw, t.raw)
    }
  }

  if (sources.outlineTitles && cleanTerms.length > 0) {
    for (const title of sources.outlineTitles) {
      const foldedTitle = foldCase(title)
      for (const t of cleanTerms) {
        if (foldedTitle.includes(t.folded)) push('outline', t.raw, title)
      }
    }
  }

  const attachmentNames = (sources.attachmentNames ?? []).filter((n) => n.trim().length > 0)
  return {
    matches,
    attachmentCount: attachmentNames.length,
    attachmentNames,
  }
}

/** Reads metadata, XMP, outline, and embedded files directly from an unlocked PDF.js proxy. */
export async function scanResidualChannelsFromProxy(
  proxy: PDFDocumentProxy,
  terms: readonly string[],
): Promise<ResidualScanReport> {
  const [metaRes, outlineRes, attachRes] = await Promise.all([
    proxy.getMetadata().catch(() => null),
    proxy.getOutline().catch(() => null),
    proxy.getAttachments().catch(() => null),
  ])

  let xmpRaw: string | null = null
  const xmp = metaRes?.metadata as
    { getRaw?: () => string; getAll?: () => Record<string, unknown> } | null | undefined
  if (xmp) {
    if (typeof xmp.getRaw === 'function') {
      xmpRaw = xmp.getRaw()
    } else if (typeof xmp.getAll === 'function') {
      xmpRaw = Object.values(xmp.getAll())
        .map((v) => String(v ?? ''))
        .join(' ')
    }
  }

  const info = (metaRes?.info as Record<string, unknown> | undefined) ?? null
  const outlineTitles = flattenOutlineTitles(
    outlineRes as readonly { title?: string; items?: unknown[] }[] | null,
  )
  const attachmentNames =
    attachRes instanceof Map
      ? [...attachRes.keys()].map(String)
      : attachRes && typeof attachRes === 'object'
        ? Object.keys(attachRes)
        : []

  return findResidualMatches({ info, xmpRaw, outlineTitles, attachmentNames }, terms)
}
