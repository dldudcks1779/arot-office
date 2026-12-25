import type { AgentSkill, AgentToolCall, AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import { t } from '../i18n/locale'
import type { ElementEntry, ParseMap } from '../document/parse-map'
import { compileOps, type HtmlOp, type OpError } from '../document/ops'
import { applyPatches } from '../document/patch'
import { lineOf } from '../document/match'
import { insertOp } from '../document/insert-presets'
import type { ImageSearchResult } from '../../shared/ipc'
import { buildProjection, type RedactionProjection } from './redact'
import { redactGuardForOps } from './redact-guard'
import {
  briefPinEdit,
  briefSummary,
  injectBrief,
  parseBrief,
  type Brief,
  type BriefStyle,
} from '../document/brief'
import { declaresPaper, type PageSetup } from '../document/page-setup'
import { formatPageReport, type PageMeasure } from '../document/page-report'
import {
  buildPageWriterRequest,
  extractPageHtml,
  PLAN_MAX_CHARS,
  type PageWriteResult,
  type PageWriteSpec,
} from './page-writer'
import { BRIEF_FORMAT, BRIEF_TASKS, type BriefPlanResult, type BriefPlanSpec } from './brief-writer'
import type { InfographicSourceText } from '@genoffice/pipelines/infographics'
import {
  briefDiagramCount,
  countMarkerAttributes,
  documentInfographicSources,
  diagramFigureRanges,
  editsInsideDiagram,
  DIAGRAM_EDIT_PROBLEM,
  MARKER_FORM_PROBLEM,
  MARKER_PLACE_PROBLEM,
  markersInTextLevel,
  pageBodyFont,
  pageLang,
  prepareInfographics,
} from './infographic-markers'

export const CONTEXT_MAX_CHARS = 8000
export const OUTLINE_MAX_LINES = 80
export const READ_PAGE_CHARS = 12000
export const SELECTION_MAX_CHARS = 4000
const PREVIEW_CHARS = 60
/** head + start of body handed to the brief writer for restyle / extract */
const PAGE_HEAD_CHARS = 8000

/** What the skill needs from the app; every getter reads live state. */
export interface HtmlDocAccess {
  getText(): string
  getVersion(): number
  getMap(): ParseMap
  /** version of the last edit that did not come from the AI (typing, ribbon) */
  getLastManualVersion(): number
  getFilePath(): string | null
  /** element the user selected in the preview / source, if any */
  getSelectedSid(): number | null
  /** compile + apply atomically; returns the applied patch ranges (post-edit offsets) or errors */
  applyOps(
    ops: HtmlOp[],
    label: string,
  ): { ok: true; ranges: Array<[number, number]> } | { ok: false; errors: OpError[] }
  replaceAll(html: string, label: string): void
  /** brief drafting as its own streamed request (see brief-writer.ts); resolves with the raw JSON object */
  planBrief?(spec: BriefPlanSpec, signal?: AbortSignal): Promise<BriefPlanResult>
  /** brief card; resolves with the confirmed (possibly edited) brief, a request for another one, or cancelled */
  confirmBrief?(brief: Brief): Promise<BriefDecision>
  /** whole-page generation as its own streamed request (see page-writer.ts); the app previews the draft and asks about partial pages */
  writePage?(spec: PageWriteSpec, signal?: AbortSignal): Promise<PageWriteResult>
  /**
   * The connection takes no second request for the page (Antigravity, decision
   * 0192): plan_page takes the brief the model drafted, and write_page the HTML
   * it wrote, in place of the requests that would draft and write them.
   */
  modelWritesPage?(): boolean
  /** the instruction of the current run, handed to the page writer (which never sees the conversation) */
  getInstruction?(): string
  /** turn an `attachment://<file name>` reference into a usable src (assets/ path or data URL) */
  resolveAttachmentSrc?(
    ref: string,
  ): Promise<{ ok: true; src: string } | { ok: false; error: string }>
  /** names of the attachments the model can reference; lets refs to names with spaces or parentheses match whole */
  listAttachmentNames?(): string[]
  /** exact names of the image files in this chat, for the prompt */
  listImageAttachmentNames?(): string[]
  /** lay the current text out on the paper it prints on and measure the pages; null when the preview cannot answer */
  measurePages?(): Promise<{ setup: PageSetup; measure: PageMeasure } | null>
  /**
   * What this conversation's diagrams may draw values from besides the open
   * document: the user's messages and answers, and the files, pages and search
   * results read, as the model received them (withheld content already out).
   */
  getInfographicSources?(): InfographicSourceText[]
  /**
   * The document text when this conversation's first run started; null
   * before it. Diagram evidence from the document comes only from text that
   * was already there then, so nothing the AI wrote in this conversation
   * backs a value. Absent: the whole open document counts.
   */
  getConversationStart?(): string | null
  /** ask the person before diagrams with made-up example figures land; false when declined or closed */
  confirmSampleInfographics?(count: number): Promise<boolean>
}

export type PlanMode = 'new' | 'redesign' | 'restyle' | 'extract'

export type BriefDecision =
  { kind: 'confirmed'; brief: Brief } | { kind: 'redo'; note: string } | { kind: 'cancelled' }

const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v))

function coerceStyle(raw: unknown): BriefStyle | null {
  const style = (raw ?? {}) as Record<string, unknown>
  if (typeof style !== 'object' || !String(style.tone ?? '').trim()) return null
  const palette = (style.palette ?? {}) as Record<string, unknown>
  const typography = (style.typography ?? {}) as Record<string, unknown>
  const tokens = (style.tokens ?? {}) as Record<string, unknown>
  return {
    name: str(style.name)?.trim() || undefined,
    tone: String(style.tone).trim(),
    palette: {
      primary: str(palette.primary),
      accent: str(palette.accent),
      bg: str(palette.bg),
      surface: str(palette.surface),
      text: str(palette.text),
    },
    typography: {
      heading: str(typography.heading),
      body: str(typography.body),
      scale: str(typography.scale),
    },
    tokens: {
      radius: str(tokens.radius),
      spacing: str(tokens.spacing),
      shadow: str(tokens.shadow),
    },
    layout: str(style.layout),
    density: str(style.density),
    docx_friendly: Boolean(style.docx_friendly),
  }
}

/** the writer may emit the reference material as an object or list; the page writer reads text */
function contextText(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined
  if (typeof v === 'string') return v
  return JSON.stringify(v, null, 1)
}

const MAX_ALTERNATIVES = 2

/** a missing/unknown mode is read from the document: empty → new page, otherwise only pin the brief */
function planMode(raw: unknown, text: string): PlanMode {
  if (raw === 'new' || raw === 'redesign' || raw === 'restyle' || raw === 'extract') return raw
  return text.trim() ? 'extract' : 'new'
}

function coerceBrief(input: Record<string, unknown>): Brief | string {
  const coreHook = String(input.core_hook ?? '').trim()
  const sections = Array.isArray(input.sections) ? input.sections : []
  if (!coreHook) return 'core_hook is required'
  const style = coerceStyle(input.style)
  if (!style) return 'style.tone is required'
  if (sections.length === 0) return 'sections must be non-empty'
  const alternatives = (Array.isArray(input.alternatives) ? input.alternatives : [])
    .map(coerceStyle)
    .filter((s): s is BriefStyle => s !== null)
    .slice(0, MAX_ALTERNATIVES)
  const meta = (input.meta ?? {}) as Record<string, unknown>
  return {
    core_hook: coreHook,
    style,
    alternatives: alternatives.length ? alternatives : undefined,
    sections: sections.map((raw) => {
      const sec = (raw ?? {}) as Record<string, unknown>
      return {
        title: String(sec.title ?? '').trim() || 'Untitled',
        type: str(sec.type),
        brief: String(sec.brief ?? '').trim(),
        layout: str(sec.layout),
        image_queries: Array.isArray(sec.image_queries) ? sec.image_queries.map(String) : undefined,
      }
    }),
    meta: {
      title: str(meta.title),
      language: str(meta.language),
      audience: str(meta.audience),
      length: str(meta.length),
    },
    version: 1,
  }
}

/** Skip structural/no-content elements in the outline; the model can still address them via read_source */
const OUTLINE_SKIP = new Set([
  'html',
  'head',
  'body',
  'meta',
  'link',
  'script',
  'style',
  'br',
  'wbr',
  'template',
  'noscript',
])

function textPreview(proj: RedactionProjection, e: ElementEntry): string {
  const inner = proj
    .projectRange(e.inner[0], e.inner[1])
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return inner.length > PREVIEW_CHARS ? `${inner.slice(0, PREVIEW_CHARS)}…` : inner
}

/**
 * A start tag with its withheld attribute values already replaced — `src` and
 * `href` are exactly where a key or a signed URL tends to live, and the outline
 * prints them.
 */
function attrsPreview(proj: RedactionProjection, e: ElementEntry): string {
  const tag = proj.projectRange(e.startTag[0], e.startTag[1])
  const id = /\sid\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
  const cls = /\sclass\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
  const src = /\s(?:src|href)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
  const parts: string[] = []
  if (id) parts.push(`#${id}`)
  if (cls) parts.push(`.${cls.trim().split(/\s+/).slice(0, 3).join('.')}`)
  if (src && (e.tag === 'img' || e.tag === 'a' || e.tag === 'source'))
    parts.push(`(${src.slice(0, 40)})`)
  return parts.join('')
}

/**
 * The projection is required rather than optional on purpose: a call site that
 * forgot it would print the reader's secrets into the outline, and nothing in
 * the type would say so. Line numbers are the *view's*, because that is the text
 * the model is shown and the numbering it will read.
 */
export function buildOutline(
  proj: RedactionProjection,
  map: ParseMap,
  opts: { depth?: number; fromSid?: number; maxLines?: number } = {},
): string {
  const depthLimit = opts.depth ?? 3
  const root = opts.fromSid !== undefined ? map.bySid.get(opts.fromSid) : undefined
  const maxLines = opts.maxLines ?? OUTLINE_MAX_LINES
  const lines: string[] = []
  let skipped = 0
  const baseDepth = root ? root.depth : 0
  for (const e of map.elements) {
    if (root && !(e.range[0] >= root.range[0] && e.range[1] <= root.range[1])) continue
    if (OUTLINE_SKIP.has(e.tag) && e.tag !== 'style' && e.tag !== 'script') continue
    if (e.tag === 'style' || e.tag === 'script') {
      // keep one line for each so the model knows they exist
    }
    const rel = e.depth - baseDepth
    if (rel > depthLimit) {
      skipped++
      continue
    }
    if (lines.length >= maxLines) {
      skipped++
      continue
    }
    const l1 = lineOf(proj.view, proj.toViewOffset(e.range[0]))
    const l2 = lineOf(proj.view, proj.toViewOffset(Math.max(e.range[0], e.range[1] - 1)))
    const where = l1 === l2 ? `L${l1}` : `L${l1}-L${l2}`
    const indent = '  '.repeat(Math.max(0, rel - 1))
    const preview = OUTLINE_SKIP.has(e.tag) ? '' : textPreview(proj, e)
    lines.push(
      `${where.padEnd(11)} sid=${String(e.sid).padEnd(4)} ${indent}${e.tag}${attrsPreview(proj, e)}${preview ? `  "${preview}"` : ''}`,
    )
  }
  if (skipped > 0)
    lines.push(`… (${skipped} more elements; use read_source or get_outline with from_sid / depth)`)
  return lines.join('\n')
}

function numbered(text: string, fromLine: number): string {
  return text
    .split('\n')
    .map((l, i) => `${String(fromLine + i).padStart(5)}| ${l}`)
    .join('\n')
}

export const AGENT_TOOLS: AgentToolDef[] = [
  {
    name: 'get_outline',
    description:
      'Structural outline of the document: one line per element with its line range, stable element id (sid), tag, id/class and a text preview. Use it to find where to read or edit. Narrow with from_sid / depth for large documents.',
    inputSchema: {
      type: 'object',
      properties: {
        depth: { type: 'integer', description: 'Nesting depth to show (default 3)' },
        from_sid: { type: 'integer', description: 'Only this element and its subtree' },
      },
    },
  },
  {
    name: 'read_source',
    description:
      'Read a slice of the HTML source with line numbers. Address by line range, or by sid to read one element. Long results are paged (page starts at 0).',
    inputSchema: {
      type: 'object',
      properties: {
        start_line: { type: 'integer' },
        end_line: { type: 'integer' },
        sid: { type: 'integer' },
        page: { type: 'integer' },
      },
    },
  },
  {
    name: 'apply_ops',
    description:
      'Apply a batch of edits to the HTML source atomically: every op is validated first and either all are applied or none. Ops: ' +
      '`str_replace {old, new, sid?, replace_all?}` exact search-and-replace (old must match once; scope with sid when markup repeats); ' +
      '`replace_element {sid, html}` swap the whole element; `set_inner_html {sid, html}`; `set_text {sid, text}` (text is escaped for you); ' +
      '`insert_html {sid, position: before|after|prepend|append, html}`; `remove {sid}`; `move {sid, position: before|after, ref_sid}`; ' +
      '`set_attr {sid, name, value|null}`; `set_style {sid, styles: {prop: value|null}}` merges inline style. ' +
      'Prefer sid-addressed ops for single elements and str_replace for scattered text or CSS/JS edits. Keep unrelated markup, indentation and attribute order untouched. ' +
      'To place an attached image, write `attachment://<file name>` (the exact name from the attachment list) wherever a src/url value goes — set_attr value, an <img src> inside html, or a CSS url(); the app substitutes the real file itself. Never type base64 or data: URLs into ops, and never ask the user to paste base64.',
    inputSchema: {
      type: 'object',
      required: ['ops'],
      properties: {
        ops: {
          type: 'array',
          minItems: 1,
          maxItems: 40,
          items: {
            type: 'object',
            required: ['op'],
            properties: {
              op: {
                type: 'string',
                enum: [
                  'str_replace',
                  'replace_element',
                  'set_inner_html',
                  'set_text',
                  'insert_html',
                  'remove',
                  'move',
                  'set_attr',
                  'set_style',
                ],
              },
              old: { type: 'string' },
              new: { type: 'string' },
              replace_all: { type: 'boolean' },
              sid: { type: 'integer' },
              ref_sid: { type: 'integer' },
              html: { type: 'string' },
              text: { type: 'string' },
              position: { type: 'string', enum: ['before', 'after', 'prepend', 'append'] },
              name: { type: 'string' },
              value: { type: ['string', 'null'] },
              styles: { type: 'object', additionalProperties: { type: ['string', 'null'] } },
            },
          },
        },
        summary: { type: 'string', description: 'One short sentence shown to the user' },
      },
    },
  },
  {
    name: 'plan_page',
    description:
      '[Always before generating a new page or a full redesign, and when the user asks to restyle or "extract the brief" of an existing page] The system drafts the brief from this conversation (it reads the questionnaire answers, web_search findings, attachments and the page) and shows it to the user as style tiles with editable fields; pass only the mode and short notes. With mode "new" or "redesign" the confirmed brief is written into a page by the system right away (you do not write HTML yourself). Do not describe the brief in your reply.',
    inputSchema: {
      type: 'object',
      required: ['mode'],
      properties: {
        mode: {
          type: 'string',
          enum: ['new', 'redesign', 'restyle', 'extract'],
          description:
            'new = empty document, the page is generated after confirmation; redesign = the user asked to rebuild the whole page, generated after confirmation; restyle = keep the structure, you update --brief-* variables with apply_ops afterwards; extract = only pin the inferred brief',
        },
        notes: {
          type: 'string',
          description:
            'At most three sentences the brief must honor: the choices the user made, a redo note, a direction hint. No facts or copy here; the writer reads the conversation.',
        },
      },
    },
  },
  {
    name: 'check_pages',
    description:
      'How the document prints, measured with the print engine on the paper its @page rule declares (A4 when it declares none): the page count, how full each page is, the element that starts each page, forced page breaks and the elements a page boundary cuts in two. Read-only. Use it for documents meant for paper, after the page is written and after every edit that changes what fits on a page.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'write_document',
    description:
      '[Content-first documents only: the user wants text written (article, guide, memo, announcement), not a designed page] Hands a plan to the system document writer, which writes the whole document as a clean single-column page. Give the title, a plan (outline, key points, length, voice) and the reference material in context. Everything else — new designed pages and full redesigns — goes through plan_page; single edits use apply_ops.',
    inputSchema: {
      type: 'object',
      required: ['plan'],
      properties: {
        title: { type: 'string' },
        plan: {
          type: 'string',
          description: 'outline and key points the document must cover, length, voice',
        },
        context: {
          type: 'string',
          description: 'facts, figures and source text the document must draw on',
        },
      },
    },
  },
  {
    name: 'image_search',
    description:
      'Search the web for images. Returns a list of image URLs with titles and sizes; after picking one, place it with apply_ops (an <img> whose src is the imageUrl). For illustration/diagram-style art that search cannot find, or when the user asks you to generate/draw a picture, use generate_image instead.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'image search keywords (English works better)' },
        maxResults: { type: 'integer', description: 'maximum number of results, default 8' },
      },
      required: ['query'],
    },
  },
  {
    name: 'generate_image',
    description:
      'Generate an illustration with AI from a text prompt and insert it into the page (after the selected element, else at the end of <body>). For illustration/diagram-style art that image_search cannot find, or when the user asks to generate/draw a picture.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'detailed English description of the image to generate',
        },
        aspectRatio: {
          type: 'string',
          description: 'e.g. "1:1", "16:9", "4:3"; omit for the default',
        },
        model: {
          type: 'string',
          description:
            'image model name, only when the user named a model; the app uses it if the current image route offers it, otherwise it answers with the models it can use',
        },
        alt: { type: 'string', description: 'alt text describing the image' },
      },
      required: ['prompt'],
    },
  },
]

/** tools that hand the writing to a second model request */
const WRITER_TOOLS: ReadonlySet<string> = new Set(['plan_page', 'write_document'])

/** plan_page where the model drafts the brief itself (see HtmlDocAccess.modelWritesPage) */
const PLAN_PAGE_WITH_BRIEF: AgentToolDef = {
  name: 'plan_page',
  description:
    '[Always before a new designed page or a full redesign, and when the user asks to restyle or "extract the brief" of an existing page] You draft the brief and the app shows it to the user as style tiles with editable fields. Call it with only the mode to get the brief format, then again with brief filled in. Do not describe the brief in your reply.',
  inputSchema: {
    type: 'object',
    required: ['mode'],
    properties: {
      mode: {
        type: 'string',
        enum: ['new', 'redesign', 'restyle', 'extract'],
        description:
          'new = empty document; redesign = the user asked to rebuild the whole page; after confirmation of either you write the page with write_page. restyle = keep the structure, update --brief-* variables with apply_ops afterwards; extract = only pin the inferred brief',
      },
      brief: {
        type: 'object',
        description: 'The brief in the format the first call returned',
      },
    },
  },
}

/** offered in place of WRITER_TOOLS (see HtmlDocAccess.modelWritesPage) */
const WRITE_PAGE_TOOL: AgentToolDef = {
  name: 'write_page',
  description:
    'Write the whole page: a new page in an empty document, or a full redesign the user asked for (it replaces the document). Pass the complete HTML document, from <!doctype html> to </html>. Edits of an existing page go through apply_ops.',
  inputSchema: {
    type: 'object',
    required: ['html'],
    properties: {
      html: {
        type: 'string',
        description:
          'the complete document: <html lang>, <head> with charset, viewport, <title> and one <style> block, then a semantic <body>',
      },
    },
  },
}

const MODEL_WRITES_NOTE = [
  '\n\n## Writing pages on this connection',
  '- You write the brief and the page yourself; the system writes neither. Where the instructions above say the system drafts the brief or writes the page, or name write_document, follow these steps instead.',
  '- A new designed page or a full redesign: plan_page with the mode (returns the brief format), plan_page again with the brief you drafted, and after the user confirms it write_page with the complete HTML document, following the rules the confirmation returns.',
  '- Written content (article, guide, memo, announcement): write_page directly, a clean single-column page without hero sections or cards.',
].join('\n')

/** appended to MODEL_WRITES_NOTE when the infographic feature is on */
const MODEL_WRITES_DIAGRAM_NOTE =
  ' A diagram goes in only where the user asked for one, as an infographic marker (see Infographics), its evidence quoted word for word from the material of this conversation.'

/** The infographic feature (markers, checks, figures) is on only where the host asks for it. */
export interface HtmlSkillOptions {
  /**
   * The AI may ask for infographics: its prompt carries the marker rules and
   * every write turns markers into checked figures. Off (the default) keeps
   * the prompt and the writes exactly as they were before the feature.
   */
  infographics?: boolean
}

/** what a write's diagrams need from the person, in the model's words */
const SAMPLE_DECLINED =
  'The user declined diagrams with made-up example figures, so nothing was written. Do not write them again; use real values from the material or ask the user for the data.'
const STOPPED_BEFORE_WRITE = 'Stopped by the user before the write; nothing was written.'

const STALE_MESSAGE =
  'The document changed since you last looked at it (the user edited it). Call get_outline or read_source again and re-plan before editing.'

const ATTACHMENT_SCHEME = 'attachment://'
const FILE_IMAGE_URL_RE = /file:\/\/[^\s"'<>()]+?\.(?:png|jpe?g|gif|webp)/gi
/** fallback token shape when no known attachment name follows the scheme */
const ATTACHMENT_REF_RE = /^[^\s"'<>()]+/
/** a known name only matches when the reference ends right after it */
const ATTACHMENT_REF_END_RE = /^(?:$|[\s"'<>),;])/

function safeDecode(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

interface AttachmentRef {
  start: number
  end: number
  /** attachment name to resolve (decoded) */
  name: string
}

/**
 * Every `attachment://…` occurrence in a string. The token is the longest known
 * attachment name (raw or URL-encoded, case-insensitive) that follows the
 * scheme, so names with spaces or parentheses match whole; otherwise it runs to
 * the next delimiter.
 */
function findAttachmentRefs(value: string, names: readonly string[]): AttachmentRef[] {
  const refs: AttachmentRef[] = []
  let at = value.indexOf(ATTACHMENT_SCHEME)
  while (at >= 0) {
    const from = at + ATTACHMENT_SCHEME.length
    const rest = value.slice(from)
    const restLower = rest.toLowerCase()
    let best: { token: string; name: string } | null = null
    for (const name of names) {
      for (const form of [name, encodeURI(name), encodeURIComponent(name)]) {
        if (
          restLower.startsWith(form.toLowerCase()) &&
          ATTACHMENT_REF_END_RE.test(rest.slice(form.length)) &&
          (!best || form.length > best.token.length)
        )
          best = { token: rest.slice(0, form.length), name }
      }
    }
    if (!best) {
      const token = ATTACHMENT_REF_RE.exec(rest)?.[0] ?? ''
      best = { token, name: safeDecode(token) }
    }
    const end = from + best.token.length
    if (best.token) refs.push({ start: at, end, name: best.name })
    at = value.indexOf(ATTACHMENT_SCHEME, Math.max(end, from))
  }
  return refs
}

function hasAttachmentRef(op: HtmlOp): boolean {
  const fields = op as unknown as Record<string, unknown>
  const inString = (v: unknown) => typeof v === 'string' && v.includes(ATTACHMENT_SCHEME)
  return (
    inString(fields.html) ||
    inString(fields.new) ||
    inString(fields.value) ||
    (op.op === 'set_style' && Object.values(op.styles).some(inString))
  )
}

/**
 * An ellipsis inside a data: URL token can only come from re-typing a
 * truncated preview of the document — the src is already corrupt and would
 * render as a broken image. Rejecting the batch up front turns a silent
 * broken image into an instructive error.
 */
const TRUNCATED_DATA_URL_RE = /data:[^\s"'<>]*(?:…|\.\.\.)/
export function findTruncatedDataUrl(ops: HtmlOp[]): number {
  const bad = (v: unknown) => typeof v === 'string' && TRUNCATED_DATA_URL_RE.test(v)
  return ops.findIndex((op) => {
    const fields = op as unknown as Record<string, unknown>
    return (
      bad(fields.html) ||
      bad(fields.new) ||
      bad(fields.old) ||
      bad(fields.value) ||
      (op.op === 'set_style' && Object.values(op.styles).some(bad))
    )
  })
}

/** `<!doctype` and the start tags that exist once per document */
const DOCUMENT_MARKERS: ReadonlyArray<readonly [string, RegExp]> = [
  ['<!doctype>', /<!doctype/gi],
  ['<html>', /<html(?=[\s/>])/gi],
  ['<head>', /<head(?=[\s/>])/gi],
  ['<body>', /<body(?=[\s/>])/gi],
]

function countMatches(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0
}

function lineCount(text: string): number {
  return countMatches(text, /\n/g) + 1
}

/**
 * A partial edit that carries a whole document (`<!doctype html>…</html>` as
 * the new content of a <style> or <title>) does not replace the page: the
 * parser drops the second skeleton and the reader gets the page twice. The
 * payload of an op may hold a doctype or an html/head/body start tag only as
 * often as the text it replaces already did — `<body>` → `<body class>` in a
 * str_replace, a replace_element of the body itself, a cleanup that removes a
 * duplicate copy. Returns the first offending op and marker, or null.
 */
export function findWholeDocumentOp(
  ops: HtmlOp[],
  text: string,
  map: ParseMap,
): { index: number; marker: string } | null {
  for (let index = 0; index < ops.length; index++) {
    const op = ops[index]!
    let payload: unknown
    let replaced = ''
    if (op.op === 'str_replace') {
      payload = op.new
      replaced = typeof op.old === 'string' ? op.old : ''
    } else if (op.op === 'replace_element' || op.op === 'set_inner_html') {
      payload = op.html
      const e = typeof op.sid === 'number' ? map.bySid.get(op.sid) : undefined
      if (e) {
        const [from, to] = op.op === 'replace_element' ? e.range : e.inner
        replaced = text.slice(from, to)
      }
    } else if (op.op === 'insert_html') {
      payload = op.html
    } else continue
    if (typeof payload !== 'string') continue
    for (const [marker, re] of DOCUMENT_MARKERS) {
      if (countMatches(payload, re) > countMatches(replaced, re)) return { index, marker }
    }
  }
  return null
}

/** the markers a batch result may not hold more of than the text before it */
function addedDocumentMarkers(before: string, after: string): string | null {
  for (const [marker, re] of DOCUMENT_MARKERS.slice(0, 2)) {
    const was = countMatches(before, re)
    const now = countMatches(after, re)
    if (now > was) return `${marker} (${was} → ${now})`
  }
  return null
}

const WHOLE_DOCUMENT_ADVICE =
  'apply_ops edits part of the page and must not carry a whole document. To rewrite the whole page, call plan_page with mode "redesign". To rewrite one section, use replace_element on that section\'s sid with only that section\'s HTML (get_outline lists the sids).'

function hasCachedFileImageRef(op: HtmlOp): boolean {
  const fields = op as unknown as Record<string, unknown>
  const hasFile = (v: unknown) => {
    if (typeof v !== 'string' || !v.includes('file://')) return false
    FILE_IMAGE_URL_RE.lastIndex = 0
    return FILE_IMAGE_URL_RE.test(v)
  }
  return (
    hasFile(fields.html) ||
    hasFile(fields.new) ||
    hasFile(fields.value) ||
    (op.op === 'set_style' && Object.values(op.styles).some(hasFile))
  )
}

/**
 * Expand `file://` URLs pointing into the app's validated local image store
 * (from MCP / Obsidian / Notion / Canva / generated images) into saved `assets/`
 * paths or inline `data:` URLs so the preview and saved HTML never contain raw
 * `file://` srcs. Any `file://` URL outside the app's image store is refused by
 * `htmlApi.fetchImage` -> `readGeneratedImage` and reported as an error.
 */
export async function expandCachedFileImageRefs(
  ops: HtmlOp[],
  persist: (
    url: string,
  ) => Promise<{ src: string; where: 'assets' | 'inline' | 'remote' }> = persistImageSrc,
): Promise<{ ops: HtmlOp[]; errors: string[] }> {
  const srcByUrl = new Map<string, string>()
  const errors: string[] = []
  const collect = (value: unknown): void => {
    if (typeof value !== 'string' || !value.includes('file://')) return
    FILE_IMAGE_URL_RE.lastIndex = 0
    for (const m of value.matchAll(FILE_IMAGE_URL_RE)) {
      if (m[0]) srcByUrl.set(m[0], '')
    }
  }
  for (const op of ops) {
    const fields = op as unknown as Record<string, unknown>
    collect(fields.html)
    collect(fields.new)
    collect(fields.value)
    if (op.op === 'set_style') for (const v of Object.values(op.styles)) collect(v)
  }
  if (srcByUrl.size === 0) return { ops, errors }
  for (const url of srcByUrl.keys()) {
    const landed = await persist(url)
    if (landed.where === 'remote') {
      errors.push(`${url}: could not load cached image`)
    } else {
      srcByUrl.set(url, landed.src)
    }
  }
  if (errors.length > 0) return { ops, errors }
  const expand = (value: unknown): unknown => {
    if (typeof value !== 'string' || !value.includes('file://')) return value
    return value.replace(FILE_IMAGE_URL_RE, (match) => srcByUrl.get(match) ?? match)
  }
  const expanded = ops.map((op) => {
    const fields = op as unknown as Record<string, unknown>
    const next: Record<string, unknown> = {
      ...fields,
      ...('html' in fields ? { html: expand(fields.html) } : {}),
      ...('new' in fields ? { new: expand(fields.new) } : {}),
      ...('value' in fields ? { value: expand(fields.value) } : {}),
    }
    if (op.op === 'set_style') {
      next.styles = Object.fromEntries(
        Object.entries(op.styles).map(([k, v]) => [k, expand(v) as string | null]),
      )
    }
    return next as unknown as HtmlOp
  })
  return { ops: expanded, errors }
}

/**
 * Replace `attachment://` references in op payload strings with real srcs so
 * the model never streams file bytes through tool arguments (a gateway drops
 * long tool-argument streams — the r182 base64-logo failure). `old` is left
 * untouched: it must match the document, which holds the expanded src.
 */
export async function expandAttachmentRefs(
  ops: HtmlOp[],
  resolve: NonNullable<HtmlDocAccess['resolveAttachmentSrc']>,
  names: readonly string[] = [],
): Promise<{ ops: HtmlOp[]; errors: string[] }> {
  const srcByName = new Map<string, string>()
  const errors: string[] = []
  const collect = (value: unknown): void => {
    if (typeof value !== 'string') return
    for (const ref of findAttachmentRefs(value, names)) srcByName.set(ref.name, '')
  }
  for (const op of ops) {
    const fields = op as unknown as Record<string, unknown>
    collect(fields.html)
    collect(fields.new)
    collect(fields.value)
    if (op.op === 'set_style') for (const v of Object.values(op.styles)) collect(v)
  }
  for (const name of srcByName.keys()) {
    const r = await resolve(name)
    if (r.ok) srcByName.set(name, r.src)
    else errors.push(`${ATTACHMENT_SCHEME}${name}: ${r.error}`)
  }
  if (errors.length > 0) return { ops, errors }
  if (srcByName.size === 0) return { ops, errors }
  const expand = (value: unknown): unknown => {
    if (typeof value !== 'string') return value
    let out = ''
    let cursor = 0
    for (const ref of findAttachmentRefs(value, names)) {
      out +=
        value.slice(cursor, ref.start) +
        (srcByName.get(ref.name) ?? value.slice(ref.start, ref.end))
      cursor = ref.end
    }
    return out + value.slice(cursor)
  }
  const expanded = ops.map((op) => {
    const fields = op as unknown as Record<string, unknown>
    const next: Record<string, unknown> = {
      ...fields,
      ...('html' in fields ? { html: expand(fields.html) } : {}),
      ...('new' in fields ? { new: expand(fields.new) } : {}),
      ...('value' in fields ? { value: expand(fields.value) } : {}),
    }
    if (op.op === 'set_style') {
      next.styles = Object.fromEntries(
        Object.entries(op.styles).map(([k, v]) => [k, expand(v) as string | null]),
      )
    }
    return next as unknown as HtmlOp
  })
  return { ops: expanded, errors }
}

/** attribute-value escaping for tool-authored markup (same set insert-presets escapes) */
function escAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
}

/** magic-byte sniff: the fetch handler's content-type mapping defaults unknown
 *  types to jpeg, which would store webp/svg bytes under a lying extension */
function sniffImageExt(base64: string): 'png' | 'jpg' | 'gif' | null {
  let head: string
  try {
    head = atob(base64.slice(0, 12))
  } catch {
    return null
  }
  if (head.startsWith('\x89PNG')) return 'png'
  if (head.startsWith('GIF8')) return 'gif'
  if (head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xd8) return 'jpg'
  return null
}

/**
 * Where an AI-sourced image lands in the document — the same chain the
 * attachment:// expansion uses: assets/ next to a saved document, an inline
 * data URL when the document has no saved location yet, the hot-linked URL
 * itself when the host refused the download (the preview loads remote images).
 */
async function persistImageSrc(
  url: string,
): Promise<{ src: string; where: 'assets' | 'inline' | 'remote' }> {
  try {
    const fetched = await window.htmlApi.fetchImage(url)
    if (fetched) {
      const ext = sniffImageExt(fetched.base64)
      if (ext) {
        const rel = await window.htmlApi.saveImage({ base64: fetched.base64, ext })
        if (rel) return { src: rel, where: 'assets' }
      }
      return { src: `data:${fetched.mime};base64,${fetched.base64}`, where: 'inline' }
    }
  } catch {
    // fall through to the hot-linked URL
  }
  return { src: url, where: 'remote' }
}

/**
 * image_search (read-only): the same main-process image search as
 * docs/sheets/slides (Serper etc. with DuckDuckGo fallback). A backend failure
 * must not read as an empty gallery — the model would fabricate image choices.
 */
async function executeImageSearch(call: AgentToolCall): Promise<ToolExecution> {
  const summary = t('aiToolImageSearch')
  const query = String(call.input.query ?? '').trim()
  if (!query) return { output: 'query must not be empty', isError: true, summary }
  const r: ImageSearchResult = await window.htmlApi.imageSearch(
    query,
    Number(call.input.maxResults) || 8,
  )
  if (r.method === 'error') {
    return {
      output: `image search failed (service error, not an empty result — you may retry): ${r.error ?? 'unknown error'}`,
      isError: true,
      summary,
    }
  }
  const lines = r.images.map(
    (im, i) =>
      `${i + 1}. ${im.title || '(untitled)'} [${im.width ?? '?'}x${im.height ?? '?'}]\n   ${im.imageUrl}`,
  )
  return {
    output: lines.join('\n') || '(no images)',
    mutated: false,
    summary: t('aiToolImageSearchDone', { query, count: r.images.length }),
  }
}

/** hidden from the tool list while no image provider is reachable (see createHtmlSkill) */
export const IMAGE_GEN_OFF_NOTE =
  '\n\nNote: generate_image is currently unavailable (no image provider: no Codex or Google Antigravity subscription connected and no image API key in Settings). Do not call or promise it; use image_search for imagery. If the user uses a ChatGPT plan: making images needs the Codex program signed in with the same ChatGPT account (Settings > AI > Codex); the direct ChatGPT connection in the app cannot make images because OpenAI does not allow it. Tell the user this when they ask for an image.'

export function createHtmlSkillCore(
  access: HtmlDocAccess,
  options: HtmlSkillOptions = {},
): {
  buildContext(): string
  executeTool(call: AgentToolCall, signal?: AbortSignal): ToolExecution | Promise<ToolExecution>
} {
  const figuresOn = options.infographics === true
  /** version the model last saw; index/sid-addressed writes refuse when the user edited after it */
  let seenVersion = -1
  const markSeen = () => {
    seenVersion = access.getVersion()
  }
  const stale = () => access.getLastManualVersion() > seenVersion
  let currentSignal: AbortSignal | undefined
  /** the brief confirmed before write_page (HtmlDocAccess.modelWritesPage): the page must hold the diagrams it names */
  let briefForWritePage: Brief | null = null

  /**
   * The open document as a reader sees it (withheld spans, example diagrams
   * and text the conversation added left out; a diagram's text under the
   * names of its source line), then the conversation's material.
   */
  const infographicSources = (): InfographicSourceText[] => [
    ...documentInfographicSources(
      buildProjection(access.getText(), access.getMap()),
      access.getConversationStart?.() ?? null,
    ),
    ...(access.getInfographicSources?.() ?? []),
  ]

  type DrawnFigures =
    { ok: true; texts: string[]; figures: number } | { ok: false; message: string }

  /**
   * The markers in the new content of one write, swapped for their figures
   * (`page` is the HTML whose lang and body font the figures follow). Answers
   * at once unless a figure holds example data: then the person is asked, and
   * a stop or a user edit while the question is open refuses the write.
   */
  const drawFigures = (texts: string[], page: string): DrawnFigures | Promise<DrawnFigures> => {
    const prepared = prepareInfographics(texts, {
      sources: infographicSources,
      lang: pageLang(page),
      fontFamily: pageBodyFont(page),
      allowedStray: countMarkerAttributes(access.getText()),
    })
    if (!prepared.ok) return { ok: false, message: prepared.message }
    if (prepared.samples === 0) return prepared
    const ask = access.confirmSampleInfographics
    return (ask ? ask(prepared.samples) : Promise.resolve(false)).then((allowed): DrawnFigures => {
      if (currentSignal?.aborted) return { ok: false, message: STOPPED_BEFORE_WRITE }
      if (!allowed) return { ok: false, message: SAMPLE_DECLINED }
      if (access.getText().trim() && stale()) return { ok: false, message: STALE_MESSAGE }
      return prepared
    })
  }

  /** the print layout in the model's terms; null when the preview cannot measure it */
  const pageReport = async (): Promise<string | null> => {
    const measured = await access.measurePages?.()
    if (!measured) return null
    const map = access.getMap()
    const proj = buildProjection(access.getText(), map)
    return formatPageReport(measured.setup, measured.measure, (sid) => {
      const e = map.bySid.get(sid)
      if (!e) return null
      // enough to recognise the element: the report names one per page and per cut
      const preview = textPreview(proj, e).slice(0, 32)
      return `${e.tag}${attrsPreview(proj, e)}${preview ? ` "${preview}"` : ''}`
    })
  }

  const landPage = async (
    spec: PageWriteSpec,
    preface: string,
    /** how the model tries again when the page's diagrams are refused */
    retry: string,
  ): Promise<ToolExecution> => {
    const summary = t('aiToolWritePage')
    if (!access.writePage)
      return { output: 'page generation is not available here', isError: true, summary }
    const result = await access.writePage(spec, currentSignal)
    if (!result.ok || !result.html)
      return {
        output: `${preface}\nThe page writer produced nothing (${result.error ?? 'no output'}); the document is unchanged. Tell the user briefly and offer to try again.`,
        isError: true,
        summary: t('aiToolWritePageFailed'),
      }
    return landHtml({ html: result.html, truncated: result.truncated }, preface, {
      // the confirmed brief's "Infographic:" lines, or those of the part of the plan the writer sees
      expected:
        spec.kind === 'design'
          ? briefDiagramCount(spec.brief.sections)
          : briefDiagramCount([{ brief: spec.plan.slice(0, PLAN_MAX_CHARS) }]),
      named: spec.kind === 'design' ? 'confirmed brief' : 'plan',
      retry,
    })
  }

  /** put a written page into the document and report it to the model */
  const landHtml = async (
    result: { html: string; truncated?: boolean | undefined },
    preface: string,
    /** diagrams the confirmed brief (or the plan) names, and how the model tries again when they are refused */
    diagrams: { expected: number; named: string; retry: string },
  ): Promise<ToolExecution> => {
    const summary = t('aiToolWritePage')
    const refuse = (message: string): ToolExecution => ({
      output: `${preface ? `${preface}\n` : ''}${message}\nThe document is unchanged. ${diagrams.retry}`,
      isError: true,
      summary: t('aiToolWritePageFailed'),
    })
    let finalHtml = result.html
    let figureCount = 0
    if (figuresOn) {
      const missing = (held: number) =>
        refuse(
          `The ${diagrams.named} names ${diagrams.expected} diagram(s), but the page holds ${held} marker(s), so nothing was written. When the material lacks or contradicts a value a diagram needs, ask the user for it with ask_questions first.`,
        )
      // checked before anything is drawn or asked: fewer markers in any form cannot be enough
      if (countMarkerAttributes(result.html) < diagrams.expected)
        return missing(countMarkerAttributes(result.html))
      if (markersInTextLevel(result.html) > 0) return refuse(MARKER_PLACE_PROBLEM)
      // every marker becomes its figure before anything lands; one that cannot refuses the page
      const drawn = await drawFigures([result.html], result.html)
      if (!drawn.ok) return refuse(drawn.message)
      if (drawn.figures < diagrams.expected) return missing(drawn.figures)
      finalHtml = drawn.texts[0]!
      figureCount = drawn.figures
      if (countMarkerAttributes(finalHtml) > countMarkerAttributes(access.getText()))
        return refuse(MARKER_FORM_PROBLEM)
    }
    if (finalHtml.includes('file://')) {
      FILE_IMAGE_URL_RE.lastIndex = 0
      const urls = new Set<string>()
      for (const m of finalHtml.matchAll(FILE_IMAGE_URL_RE)) {
        if (m[0]) urls.add(m[0])
      }
      for (const url of urls) {
        const landed = await persistImageSrc(url)
        if (landed.where !== 'remote') {
          finalHtml = finalHtml.split(url).join(landed.src)
        }
      }
    }
    access.replaceAll(finalHtml, 'generate')
    markSeen()
    const lines = finalHtml.split('\n').length
    const sections = [...finalHtml.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1])
    const figures = figureCount
      ? ` ${figureCount} diagram(s) drawn from the markers as static figures.`
      : ''
    const note = result.truncated
      ? ' The stream ended early, so the page is INCOMPLETE (the user chose to keep it): the tail is missing. Say so and offer to finish the missing sections with apply_ops.'
      : ''
    // a page written for paper was written blind: nobody has seen where its pages break yet
    const report = declaresPaper(result.html) ? await pageReport() : null
    const paper = report
      ? `\n\n${report}\nThis page is meant for paper: fix what the layout above shows as the Paper documents rules say, then describe the page.`
      : ''
    return {
      output: `${preface}\nPage written by the system (${result.html.length} chars, ${lines} lines${sections.length ? `; sections: ${sections.join(', ')}` : ''}). Version ${access.getVersion()}.${figures}${note}${paper}\nReply with one or two sentences describing the page; do not paste HTML.`,
      mutated: true,
      summary: result.truncated ? t('aiToolWritePagePartial') : summary,
    }
  }

  /** write the brief meta into the open document as one targeted edit; true when the document changed */
  const pinBrief = (brief: Brief): boolean => {
    const current = access.getText()
    const edit = briefPinEdit(current, brief)
    if (edit) {
      const r = access.applyOps([{ op: 'str_replace', old: edit.old, new: edit.new }], 'pin brief')
      if (r.ok) {
        markSeen()
        return true
      }
    } else if (parseBrief(current)) return false
    // whole-document fallback: applyOps flushes pending live edits first, so re-read rather than reuse the snapshot
    access.replaceAll(injectBrief(access.getText(), brief), 'pin brief')
    markSeen()
    return true
  }

  /** generate_image: one AI illustration, landed like the attachment pipeline does (see persistImageSrc) */
  const generateImage = async (call: AgentToolCall): Promise<ToolExecution> => {
    const summary = t('aiToolGenImage')
    const prompt = String(call.input.prompt ?? '').trim()
    if (!prompt) return { output: 'prompt must not be empty', isError: true, summary }
    const aspectRatio = String(call.input.aspectRatio ?? '').trim()
    const model = String(call.input.model ?? '').trim()
    const generated = await window.htmlApi.aiGenerateImage({
      prompt,
      ...(aspectRatio ? { aspectRatio } : {}),
      ...(model ? { model } : {}),
    })
    // never write after the user hit stop (generation may resolve long after the abort)
    if (currentSignal?.aborted)
      return { output: 'stopped by the user; the image was not inserted', isError: true, summary }
    if (!generated.url)
      return { output: generated.error ?? 'image generation failed', isError: true, summary }
    const { src, where } = await persistImageSrc(generated.url)
    if (currentSignal?.aborted)
      return { output: 'stopped by the user; the image was not inserted', isError: true, summary }
    // the generation + download can take long: user edits made meanwhile must
    // keep the freshness baseline stale, so only our own insertion marks it seen
    if (stale()) return { output: STALE_MESSAGE, isError: true, summary }
    const alt = String(call.input.alt ?? '').trim()
    const img = `<img src="${escAttr(src)}"${alt ? ` alt="${escAttr(alt)}"` : ''} style="max-width: 100%;">`
    const selectedSid = access.getSelectedSid()
    const op = insertOp(
      access.getMap(),
      selectedSid !== null ? access.getMap().bySid.get(selectedSid) : undefined,
      img,
    )
    if (!op)
      return {
        output: 'the document has no element to anchor an image to',
        isError: true,
        summary,
      }
    const result = access.applyOps([op], 'generate_image')
    if (!result.ok)
      return {
        output: result.errors.map((e) => `${e.kind.toUpperCase()}: ${e.message}`).join('\n'),
        isError: true,
        summary,
      }
    markSeen()
    const at = lineOf(access.getText(), result.ranges[0]![0])
    const landed =
      where === 'assets'
        ? `saved as ${src}`
        : where === 'inline'
          ? 'inlined as a data URL because the document has no saved location yet'
          : `hot-linked (${src}); the host may expire it`
    return {
      output:
        `Inserted the image at L${at} (${landed}). Document is now version ${access.getVersion()}.` +
        (generated.note ? `\nNote: ${generated.note}` : ''),
      mutated: true,
      summary: t('aiToolGenImageDone'),
    }
  }

  return {
    buildContext() {
      markSeen()
      // the loop asks for the context once, when a run starts: a brief of an
      // earlier run no longer binds write_page
      briefForWritePage = null
      const text = access.getText()
      const map = access.getMap()
      // one projection per read, shared by every surface below: the file
      // preview, the outline, and the selected element
      const proj = buildProjection(text, map)
      const view = proj.view
      const path = access.getFilePath()
      const title = /<title[^>]*>([^<]*)<\/title>/i.exec(view)?.[1]?.trim()
      const lines = view.split('\n').length
      const head = [
        '## Document',
        `file: ${path ? path.replace(/^.*[/\\]/, '') : '(untitled, not saved yet)'}  (${view.length.toLocaleString()} chars, ${lines} lines, version ${access.getVersion()})`,
        title ? `title: ${title}` : '',
        view.trim()
          ? ''
          : access.modelWritesPage?.()
            ? 'The document is empty: write_page creates it (a designed page after plan_page, mode new).'
            : 'The document is empty: plan_page (mode new) or write_document creates it.',
      ].filter(Boolean)
      let outline = buildOutline(proj, map, { depth: 2, maxLines: 60 })
      const selectedSid = access.getSelectedSid()
      const selected = selectedSid !== null ? map.bySid.get(selectedSid) : undefined
      let selection = ''
      if (selected) {
        const source = proj.projectRange(selected.range[0], selected.range[1])
        const clipped =
          source.length > SELECTION_MAX_CHARS
            ? `${source.slice(0, SELECTION_MAX_CHARS)}\n… (truncated; read_source sid=${selected.sid} for the rest)`
            : source
        const l1 = lineOf(proj.view, proj.toViewOffset(selected.range[0]))
        const l2 = lineOf(
          proj.view,
          proj.toViewOffset(Math.max(selected.range[0], selected.range[1] - 1)),
        )
        selection = `\n\n## User selection\nsid=${selected.sid} <${selected.tag}> L${l1}-L${l2}\nEdit/rewrite-style requests apply to this element by default.\n\`\`\`html\n${clipped}\n\`\`\``
      }
      const brief = parseBrief(text)
      const briefBlock = brief
        ? `\n\n## Brief (pinned in <meta name="genoffice:brief">)\n${briefSummary(brief)}\nNew content follows this core hook and style; a restyle starts by updating the --brief-* variables and this meta via plan_page.`
        : ''
      const budget =
        CONTEXT_MAX_CHARS - head.join('\n').length - selection.length - briefBlock.length - 40
      if (outline.length > budget)
        outline = `${outline.slice(0, Math.max(0, budget))}\n… (outline truncated; use get_outline)`
      return `${head.join('\n')}\n\noutline (sid = stable element id for apply_ops):\n${outline}${selection}${briefBlock}`
    },

    executeTool(call, signal) {
      currentSignal = signal
      const text = access.getText()
      const map = access.getMap()
      switch (call.name) {
        case 'get_outline': {
          markSeen()
          const depth = Number.isInteger(call.input.depth) ? Number(call.input.depth) : 3
          const fromSid = Number.isInteger(call.input.from_sid)
            ? Number(call.input.from_sid)
            : undefined
          if (fromSid !== undefined && !map.bySid.has(fromSid)) {
            return {
              output: `sid ${fromSid} does not exist`,
              isError: true,
              summary: t('aiToolOutline'),
            }
          }
          const out = buildOutline(buildProjection(text, map), map, {
            depth,
            fromSid,
            maxLines: 400,
          })
          return { output: out || '(empty document)', summary: t('aiToolOutline') }
        }
        case 'read_source': {
          markSeen()
          const page = Number.isInteger(call.input.page) ? Math.max(0, Number(call.input.page)) : 0
          // Line numbers the model sends address the text it was shown, which is
          // the projection — a 40-character key shown as an 11-character marker
          // moves every line after it. So the view is what we resolve lines
          // against, and the raw offsets come back through the projection.
          const proj = buildProjection(text, map)
          let from = 0
          let to = text.length
          if (Number.isInteger(call.input.sid)) {
            const e = map.bySid.get(Number(call.input.sid))
            if (!e)
              return {
                output: `sid ${String(call.input.sid)} does not exist`,
                isError: true,
                summary: t('aiToolReadSource'),
              }
            ;[from, to] = e.range
          } else if (
            Number.isInteger(call.input.start_line) ||
            Number.isInteger(call.input.end_line)
          ) {
            const lines = proj.view.split('\n')
            const s = Math.max(1, Number(call.input.start_line) || 1)
            const e = Math.min(lines.length, Number(call.input.end_line) || lines.length)
            const viewFrom = lines.slice(0, s - 1).join('\n').length + (s > 1 ? 1 : 0)
            const viewTo = lines.slice(0, e).join('\n').length
            from = proj.toRawOffset(viewFrom)
            to = proj.toRawOffset(viewTo)
          }
          const slice = proj.projectRange(from, to)
          const pages = Math.max(1, Math.ceil(slice.length / READ_PAGE_CHARS))
          const chunk = slice.slice(page * READ_PAGE_CHARS, (page + 1) * READ_PAGE_CHARS)
          const startLine = lineOf(proj.view, proj.toViewOffset(from) + page * READ_PAGE_CHARS)
          const body = numbered(chunk, startLine)
          const footer =
            pages > 1 ? `\n(page ${page + 1} of ${pages}; pass page=${page + 1} for more)` : ''
          return { output: body + footer, summary: t('aiToolReadSource') }
        }
        case 'apply_ops': {
          const ops = call.input.ops
          if (!Array.isArray(ops) || ops.length === 0) {
            return {
              output: 'ops must be a non-empty array',
              isError: true,
              summary: t('aiToolApplyOpsFailed'),
            }
          }
          const staleResult = (): ToolExecution => ({
            output: STALE_MESSAGE,
            isError: true,
            summary: t('aiToolApplyOpsFailed'),
          })
          if (stale()) return staleResult()
          // A span withheld from the model is a mark over real characters, so an
          // op reaching one destroys the reader's data silently. Checked before
          // anything is compiled or applied, so a refusal changes nothing.
          const refusal = redactGuardForOps(
            ops,
            buildProjection(access.getText(), access.getMap()),
            access.getMap(),
          )
          if (refusal) {
            return {
              output: `0 of ${ops.length} ops applied — ${refusal.reason}`,
              isError: true,
              summary: t('aiToolApplyOpsFailed'),
            }
          }
          const truncatedAt = findTruncatedDataUrl(ops as HtmlOp[])
          if (truncatedAt >= 0) {
            return {
              output: `0 of ${ops.length} ops applied — op ${truncatedAt + 1} contains a truncated data: URL (an ellipsis inside the src). Never re-type a data: src: change how the image is displayed with set_style / set_attr on its sid and leave the src untouched, or re-reference the file as attachment://<file name> and the app substitutes it.`,
              isError: true,
              summary: t('aiToolApplyOpsFailed'),
            }
          }
          const wholeDocument = findWholeDocumentOp(ops as HtmlOp[], text, map)
          if (wholeDocument) {
            return {
              output: `0 of ${ops.length} ops applied — op ${wholeDocument.index + 1} puts a whole document into a partial edit (its new HTML holds more ${wholeDocument.marker} than the text it replaces), which would append a second copy of the page. ${WHOLE_DOCUMENT_ADVICE}`,
              isError: true,
              summary: t('aiToolApplyOpsFailed'),
            }
          }
          const label =
            typeof call.input.summary === 'string' && call.input.summary
              ? call.input.summary
              : `apply_ops (${ops.length})`
          const finish = (finalOps: HtmlOp[]): ToolExecution => {
            const before = access.getText()
            // compileOps and applyPatches only read their inputs, so the batch can be
            // tried on a copy first; a result with a second doctype or <html> is a
            // duplicated page no matter which op put it there
            const trial = compileOps(before, access.getMap(), finalOps)
            if (trial.errors.length === 0) {
              const tried = applyPatches(before, trial.patches)
              const added = addedDocumentMarkers(before, tried)
              if (added)
                return {
                  output: `0 of ${ops.length} ops applied — the batch would raise the number of ${added} in the document, a copy of the page. ${WHOLE_DOCUMENT_ADVICE}`,
                  isError: true,
                  summary: t('aiToolApplyOpsFailed'),
                }
              // a diagram states checked values: it changes as a whole or not at all
              if (figuresOn && editsInsideDiagram(trial.patches, diagramFigureRanges(before)))
                return {
                  output: `0 of ${ops.length} ops applied — ${DIAGRAM_EDIT_PROBLEM}`,
                  isError: true,
                  summary: t('aiToolApplyOpsFailed'),
                }
              // a marker the conversion did not take (wrong form, in a text or attribute) must not land
              if (figuresOn && countMarkerAttributes(tried) > countMarkerAttributes(before))
                return {
                  output: `0 of ${ops.length} ops applied — ${MARKER_FORM_PROBLEM}`,
                  isError: true,
                  summary: t('aiToolApplyOpsFailed'),
                }
            }
            const result = access.applyOps(finalOps, label)
            if (!result.ok) {
              const lines = result.errors.map(
                (e) =>
                  `Op ${e.index + 1}/${ops.length} FAILED (${e.kind.toUpperCase()}): ${e.message}`,
              )
              return {
                output: `0 of ${ops.length} ops applied.\n${lines.join('\n')}`,
                isError: true,
                summary: t('aiToolApplyOpsFailed'),
              }
            }
            markSeen()
            const after = access.getText()
            const where = result.ranges.slice(0, 12).map(([a, b]) => {
              const l1 = lineOf(after, a)
              const l2 = lineOf(after, Math.max(a, b - 1))
              return l1 === l2 ? `L${l1}` : `L${l1}-L${l2}`
            })
            const health = access.getMap().errorCount - map.errorCount
            const warn =
              health > 5
                ? `\nWARNING: the edit introduced ${health} new HTML parse recoveries (unbalanced tags?). Check the preview.`
                : ''
            return {
              output: `Applied ${ops.length} op(s) at ${where.join(', ')}. Document is now version ${access.getVersion()}; it went from ${lineCount(before)} to ${lineCount(after)} lines.${warn}`,
              mutated: true,
              summary: t('aiToolApplyOps', { n: ops.length }),
            }
          }
          /** the infographic markers in the ops' new HTML (html, new) swapped for figures, or the refusal */
          const withFigures = (
            working: HtmlOp[],
          ): { ops: HtmlOp[] } | ToolExecution | Promise<{ ops: HtmlOp[] } | ToolExecution> => {
            // where the markers land decides whether a figure can stand there: a
            // <figure> inside a paragraph or heading would close it early
            const current = access.getText()
            const placed = compileOps(current, access.getMap(), working)
            if (
              placed.errors.length === 0 &&
              markersInTextLevel(applyPatches(current, placed.patches)) >
                markersInTextLevel(current)
            )
              return {
                output: `0 of ${ops.length} ops applied — ${MARKER_PLACE_PROBLEM}`,
                isError: true,
                summary: t('aiToolApplyOpsFailed'),
              }
            const slots: Array<{ index: number; key: 'html' | 'new' }> = []
            working.forEach((op, index) => {
              const fields = op as unknown as Record<string, unknown>
              for (const key of ['html', 'new'] as const)
                if (typeof fields[key] === 'string') slots.push({ index, key })
            })
            const texts = slots.map(
              ({ index, key }) => (working[index] as unknown as Record<string, string>)[key]!,
            )
            const done = (drawn: DrawnFigures): { ops: HtmlOp[] } | ToolExecution => {
              if (!drawn.ok)
                return {
                  output: `0 of ${ops.length} ops applied — ${drawn.message}`,
                  isError: true,
                  summary: t('aiToolApplyOpsFailed'),
                }
              const next = working.map((op) => ({ ...op }) as unknown as Record<string, unknown>)
              slots.forEach(({ index, key }, i) => {
                next[index]![key] = drawn.texts[i]
              })
              return { ops: next as unknown as HtmlOp[] }
            }
            const drawn = drawFigures(texts, access.getText())
            return drawn instanceof Promise ? drawn.then(done) : done(drawn)
          }
          const needsAttach =
            Boolean(access.resolveAttachmentSrc) && ops.some((op) => hasAttachmentRef(op))
          const needsFileImg = ops.some((op) => hasCachedFileImageRef(op))
          const needsFigures =
            figuresOn &&
            (ops as HtmlOp[]).some((op) => {
              const fields = op as unknown as Record<string, unknown>
              return [fields.html, fields.new].some(
                (v) => typeof v === 'string' && countMarkerAttributes(v) > 0,
              )
            })
          if (needsAttach || needsFileImg || needsFigures) {
            return (async (): Promise<ToolExecution> => {
              let working = ops as HtmlOp[]
              if (needsAttach && access.resolveAttachmentSrc) {
                const expanded = await expandAttachmentRefs(
                  working,
                  access.resolveAttachmentSrc,
                  access.listAttachmentNames?.() ?? [],
                )
                if (expanded.errors.length > 0)
                  return {
                    output: `0 of ${ops.length} ops applied — unresolved attachment reference(s):\n${expanded.errors.join('\n')}`,
                    isError: true,
                    summary: t('aiToolApplyOpsFailed'),
                  }
                working = expanded.ops
              }
              if (working.some((op) => hasCachedFileImageRef(op))) {
                const expanded = await expandCachedFileImageRefs(working)
                if (expanded.errors.length > 0)
                  return {
                    output: `0 of ${ops.length} ops applied — unresolved cached image reference(s):\n${expanded.errors.join('\n')}`,
                    isError: true,
                    summary: t('aiToolApplyOpsFailed'),
                  }
                working = expanded.ops
              }
              if (needsFigures) {
                const drawn = await withFigures(working)
                if (!('ops' in drawn)) return drawn
                working = drawn.ops
                if (currentSignal?.aborted)
                  return {
                    output: `0 of ${ops.length} ops applied — ${STOPPED_BEFORE_WRITE}`,
                    isError: true,
                    summary: t('aiToolApplyOpsFailed'),
                  }
              }
              // the user may have typed while the image was read and saved over IPC
              if (stale()) return staleResult()
              return finish(working)
            })()
          }
          return finish(ops as HtmlOp[])
        }
        case 'plan_page': {
          // a new brief replaces the last one: a cancelled, redone or failed plan leaves none
          briefForWritePage = null
          const writes = access.modelWritesPage?.() === true
          const { confirmBrief } = access
          const planBrief = writes
            ? async (): Promise<BriefPlanResult> => ({
                ok: true,
                raw: call.input.brief as Record<string, unknown>,
              })
            : access.planBrief
          if (!planBrief || !confirmBrief)
            return {
              output:
                'brief cards are not available here; describe the brief in your reply instead',
              isError: true,
              summary: t('aiToolPlan'),
            }
          const mode = planMode(call.input.mode, text)
          const spec: BriefPlanSpec = {
            mode,
            notes: str(call.input.notes),
            // the brief writer is the model: it reads the projection, not the source
            page:
              mode === 'restyle' || mode === 'extract'
                ? buildProjection(text, map).view.slice(0, PAGE_HEAD_CHARS)
                : undefined,
          }
          if (
            writes &&
            (typeof call.input.brief !== 'object' ||
              call.input.brief === null ||
              Array.isArray(call.input.brief))
          )
            return {
              output: `Draft the brief in this format and call plan_page again with mode "${mode}" and the object in brief${
                figuresOn
                  ? ". Leave out context: you write the page yourself from this conversation, and the evidence of its diagrams is quoted word for word from the original material (the user's messages, the document, files, pages and search results read), not from the brief."
                  : ' (leave out context: you keep the facts yourself).'
              }\n\n${BRIEF_FORMAT}\n\n${BRIEF_TASKS[mode]}`,
              // no brief yet, so no section count to name
              summary: t('aiDraftingBrief'),
            }
          return planBrief(spec, currentSignal).then(async (drafted) => {
            if (!drafted.ok)
              return {
                output: `The brief writer produced nothing (${drafted.error}). Tell the user briefly and offer to try again.`,
                isError: true,
                summary: t('aiToolPlanFailed'),
              }
            const brief = coerceBrief(drafted.raw)
            if (typeof brief === 'string')
              return {
                output: `The brief writer returned an unusable brief (${brief}). Call plan_page again, with notes on what it must contain.`,
                isError: true,
                summary: t('aiToolPlanFailed'),
              }
            const context = contextText(drafted.raw.context)
            const decision = await confirmBrief(brief)
            if (decision.kind === 'cancelled')
              return {
                output:
                  'The user dismissed the brief without confirming. Ask what they would like to change, or stop.',
                summary: t('aiToolPlanRejected'),
              }
            if (decision.kind === 'redo')
              return {
                output: `The user asked for a different brief${decision.note ? `: ${decision.note}` : ''}. Proposed so far:\n${briefSummary(brief)}\nCall plan_page again with notes on what must change.`,
                summary: t('aiToolPlanRejected'),
              }
            const edited = decision.brief.user_edited?.length
              ? `\nFields the user edited (keep them exactly): ${decision.brief.user_edited.join(', ')}`
              : ''
            // the user may have typed while the card was open: judge the live document, not the pre-card snapshot
            if (mode === 'new' || mode === 'redesign') {
              if (access.getText().trim() && stale())
                return { output: STALE_MESSAGE, isError: true, summary: t('aiToolPlanRejected') }
              if (writes) {
                // the app pins the confirmed brief into the page write_page lands
                if (figuresOn) briefForWritePage = decision.brief
                const request = buildPageWriterRequest(
                  {
                    kind: 'design',
                    brief: decision.brief,
                    instruction: access.getInstruction?.() ?? '',
                    context,
                  },
                  '',
                )
                return {
                  output: `Brief confirmed.${edited}\nNow write the page and pass the document to write_page; it is not written for you, and it does not go into your reply.${figuresOn ? ' The reference material is this conversation: quote diagram evidence word for word from it.' : ''}\n\n${request.system}\n\n${request.user}`,
                  summary: t('aiToolPlan', { n: decision.brief.sections.length }),
                }
              }
              return landPage(
                {
                  kind: 'design',
                  brief: decision.brief,
                  instruction: access.getInstruction?.() ?? '',
                  context,
                },
                `Brief confirmed.${edited}`,
                `To try again, call plan_page with mode "${mode}" and notes naming what must change; the user confirms the brief again.`,
              )
            }
            if (stale())
              return { output: STALE_MESSAGE, isError: true, summary: t('aiToolPlanRejected') }
            const pinned = pinBrief(decision.brief)
            return {
              output: `Brief confirmed (${mode}).${edited}\n${briefSummary(decision.brief)}\n${
                pinned
                  ? 'The brief is now pinned in <head> (meta name="genoffice:brief"). '
                  : 'The pinned brief was already current. '
              }${
                mode === 'restyle'
                  ? 'Now update the --brief-* variables and related CSS rules with apply_ops (str_replace inside <style>); keep the structure and text.'
                  : 'No page is generated in extract mode.'
              }`,
              mutated: pinned,
              summary: t('aiToolPlan', { n: decision.brief.sections.length }),
            }
          })
        }
        case 'check_pages': {
          markSeen()
          const summary = t('aiToolCheckPages')
          return pageReport().then((report) =>
            report
              ? { output: report, summary }
              : {
                  output:
                    'The print layout could not be measured right now (the preview did not answer). Do not guess page numbers; say so if the user asked about them.',
                  isError: true,
                  summary,
                },
          )
        }
        case 'write_document': {
          const plan = String(call.input.plan ?? '').trim()
          if (!plan)
            return {
              output: 'plan must be non-empty',
              isError: true,
              summary: t('aiToolWritePage'),
            }
          if (text.trim() && stale())
            return { output: STALE_MESSAGE, isError: true, summary: t('aiToolWritePage') }
          return landPage(
            {
              kind: 'content',
              title: str(call.input.title),
              plan,
              instruction: access.getInstruction?.() ?? '',
              context: str(call.input.context),
            },
            '',
            'To try again, call write_document again with the passages each diagram draws on quoted word for word in context and one "Infographic: <kind> — …" line in the plan per diagram; ask the user first for a value the material does not state.',
          )
        }
        case 'write_page': {
          const summary = t('aiToolWritePage')
          if (!access.modelWritesPage?.())
            return { output: 'write_page is not available here', isError: true, summary }
          const page = extractPageHtml(String(call.input.html ?? ''))
          if (!page.complete)
            return {
              output:
                'html must be one complete document, from <!doctype html> to </html>; the document is unchanged. Edits of an existing page go through apply_ops.',
              isError: true,
              summary,
            }
          if (text.trim() && stale()) return { output: STALE_MESSAGE, isError: true, summary }
          // the model has not seen what the reader withheld, so a whole rewrite would drop it
          if (!buildProjection(text, map).empty)
            return {
              output:
                'This page has parts withheld from you, and replacing the whole page would lose them. Edit it with apply_ops.',
              isError: true,
              summary,
            }
          const brief = briefForWritePage
          return landHtml(page, '', {
            expected: brief ? briefDiagramCount(brief.sections) : 0,
            named: 'confirmed brief',
            retry: 'Fix it and call write_page again with the whole page.',
          }).then((landed) => {
            if (!landed.isError) briefForWritePage = null
            return landed
          })
        }
        case 'image_search':
          return executeImageSearch(call)
        case 'generate_image':
          return generateImage(call)
        default:
          return { output: `Unknown tool: ${call.name}`, isError: true, summary: call.name }
      }
    },
  }
}

/** A live prompt is read on every request, so it can follow the document. */
export function createHtmlSkill(
  access: HtmlDocAccess,
  systemPrompt: string | { readonly systemPrompt: string },
  /** live predicate (the main process says image generation can run); false hides generate_image */
  imageGenAvailable?: () => boolean,
  options: HtmlSkillOptions = {},
): AgentSkill {
  const core = createHtmlSkillCore(access, options)
  const writesNote = options.infographics
    ? MODEL_WRITES_NOTE + MODEL_WRITES_DIAGRAM_NOTE
    : MODEL_WRITES_NOTE
  return {
    id: 'html',
    get systemPrompt() {
      const base = typeof systemPrompt === 'string' ? systemPrompt : systemPrompt.systemPrompt
      const writes = access.modelWritesPage?.() ? writesNote : ''
      return `${base}${writes}${imageGenAvailable?.() === false ? IMAGE_GEN_OFF_NOTE : ''}`
    },
    // live like the prompt: the loop re-reads the tool list before every request
    get tools() {
      const tools =
        imageGenAvailable?.() === false
          ? AGENT_TOOLS.filter((tl) => tl.name !== 'generate_image')
          : AGENT_TOOLS
      return access.modelWritesPage?.()
        ? [
            ...tools.filter((tl) => !WRITER_TOOLS.has(tl.name)),
            PLAN_PAGE_WITH_BRIEF,
            WRITE_PAGE_TOOL,
          ]
        : tools
    },
    buildContext: () => core.buildContext(),
    executeTool: (call, signal) => core.executeTool(call, signal),
  }
}
