import type { AgentSkill, AgentToolCall, AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import { brandText } from '@genoffice/i18n'
import { createTextSessionStore, type OpenedText } from '../html/text-sessions'
import {
  DEFAULT_INLINE_TEXT_MAX_BYTES,
  DEFAULT_TEXT_CHUNK_BYTES,
  createTextChunkSource,
  detectTextChunkHeader,
  type MobileTextChunkSource,
} from '../html/text-chunks'
import { WEB_EXPORT_MIME, saveNewFile, type SaveNewFileResult } from '../html/save-new-file'
import {
  invokeMobileCommand,
  isMobileCommandError,
  MobileCommandError,
  type MobileClient,
  type MobileDocSession,
} from '../transport'
import {
  markdownPlaceholderInstruction,
  redactedMarkdownView,
  restoreRedactedEdit,
  type MarkdownRedactedView,
} from './redaction'
import {
  wrapSkillWithViewEditGate,
  type DocumentEditCapabilities,
  type DocumentMode,
} from '../view-edit-gate'

export * from './redaction'

export const MAX_MOBILE_INLINE_IMAGE_BYTES = 5 * 1024 * 1024

const MIME_ALIASES: Readonly<Record<string, string>> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/gif': 'image/gif',
  'image/webp': 'image/webp',
}

export const ALLOWED_MOBILE_IMAGE_MIMES: ReadonlySet<string> = new Set(Object.values(MIME_ALIASES))

export interface UnsupportedMobileResult {
  readonly ok: false
  readonly error: 'unsupported-on-mobile'
}

const UNSUPPORTED_ON_MOBILE: UnsupportedMobileResult = {
  ok: false,
  error: 'unsupported-on-mobile',
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64')
  }
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text))
}

export function base64ToUtf8(b64: string): string {
  return new TextDecoder('utf-8').decode(base64ToBytes(b64))
}

export interface InlineImageInput {
  readonly bytes: Uint8Array
  readonly mime: string
  readonly alt?: string
  readonly maxBytes?: number
}

/**
 * Validates image MIME and byte limit (default 5 MiB) and encodes it as inline
 * `![alt](data:<mime>;base64,...)` markdown syntax so single-file `.md` sharing preserves images.
 */
export function inlineImageToMarkdown(input: InlineImageInput): string {
  const normalizedMime = MIME_ALIASES[input.mime.trim().toLowerCase()]
  if (!normalizedMime) {
    throw new MobileCommandError({
      code: 'INVALID_ARGUMENT',
      messageKey: 'imageUnsupportedTypeError',
      detail: `Unsupported image MIME type: ${input.mime}`,
    })
  }
  const limit = input.maxBytes ?? MAX_MOBILE_INLINE_IMAGE_BYTES
  if (input.bytes.byteLength > limit) {
    throw new MobileCommandError({
      code: 'FILE_TOO_LARGE',
      messageKey: 'imageTooLargeError',
      detail: `Image exceeds ${limit} byte limit (${input.bytes.byteLength} bytes).`,
    })
  }
  const safeAlt = (input.alt ?? '').replace(/[\r\n[\]]/g, '').trim()
  return `![${safeAlt}](data:${normalizedMime};base64,${bytesToBase64(input.bytes)})`
}

const RELATIVE_IMAGE_PATTERN =
  /!\[[^\]]*\]\(((?!https?:\/\/|data:|blob:|mailto:)[^)\s]+(?:\s+"[^"]*")?)\)/g

/**
 * Preserves existing relative markdown image syntax verbatim across edits when an editor
 * serializer might otherwise normalize or strip relative paths.
 */
export function preserveRelativeImageLinks(originalSource: string, updatedSource: string): string {
  const originalByPath = new Map<string, string>()
  for (const match of originalSource.matchAll(RELATIVE_IMAGE_PATTERN)) {
    const full = match[0]
    const target = match[1]?.trim()
    if (target) originalByPath.set(target, full)
  }
  if (originalByPath.size === 0) return updatedSource
  return updatedSource.replace(RELATIVE_IMAGE_PATTERN, (full, target: string) => {
    const trimmed = target.trim()
    return originalByPath.get(trimmed) ?? full
  })
}

export interface MobileMarkdownApiOptions {
  readonly maxInlineImageBytes?: number
}

/** The text of an opened document; `utf8: false` when the file is not valid UTF-8 (view only). */
export type MobileMarkdownOpenedText = OpenedText

/** Opened Markdown/TXT document: inline (editable when UTF-8) or read-only chunked view. */
export type MobileMarkdownOpenedDocument =
  | ({ readonly kind: 'inline' } & MobileMarkdownOpenedText)
  | { readonly kind: 'chunked'; readonly source: MobileTextChunkSource }

export type { MobileTextChunkSource }

interface TextProbeResponse {
  readonly totalBytes: number
  readonly inline: boolean
  readonly bytesBase64: string
}

interface TextRangeResponse {
  readonly offset: number
  readonly totalBytes: number
  readonly bytesBase64: string
}

export interface MobileMarkdownApi {
  /** Reads the file and remembers its envelope (BOM, line ends) and bytes for this session. */
  readDocument(session: MobileDocSession): Promise<MobileMarkdownOpenedText>
  /**
   * Opens a text document without an arbitrary size cap: files within `inlineMaxBytes` load
   * inline, while larger files open as a byte-range chunked read-only view.
   */
  openDocument(
    session: MobileDocSession,
    options?: { readonly inlineMaxBytes?: number; readonly chunkBytes?: number },
  ): Promise<MobileMarkdownOpenedDocument>
  /** Same as readDocument for bytes the caller already has (a recovery copy reopened in `session`). */
  openFromBytes(session: MobileDocSession, bytes: Uint8Array): MobileMarkdownOpenedText
  saveDocument(session: MobileDocSession, markdownText: string): Promise<{ readonly ok: true }>
  saveAsDocument(
    session: MobileDocSession | null,
    suggestedName: string,
    markdownText: string,
  ): Promise<MobileDocSession>
  shareDocument(session: MobileDocSession, markdownText: string): Promise<{ readonly ok: boolean }>
  /** Shares the backing file directly without loading all bytes into the WebView. */
  shareOriginalDocument(session: MobileDocSession): Promise<{ readonly ok: boolean }>
  /**
   * Saves a HWPX converted from the Markdown as a new file (system save dialog) without
   * changing the open document's session; resolves with the name of the written file.
   */
  saveConvertedHwpx(suggestedName: string, bytes: Uint8Array): Promise<SaveNewFileResult>
  writeRecovery(session: MobileDocSession, markdownText: string): Promise<{ readonly ok: boolean }>
  discardRecovery(docKey: string): Promise<{ readonly ok: boolean }>
  insertInlineImage(input: Omit<InlineImageInput, 'maxBytes'>): string
  // Explicitly closed desktop-only Markdown features (Spec §2.3 & §4.3)
  listWikiNotes(): Promise<[]>
  resolveWikiLinks(): Promise<[]>
  wikiBacklinks(): Promise<[]>
  wikiTags(): Promise<[]>
  uploadImage(): Promise<UnsupportedMobileResult>
  exportPdf(): Promise<UnsupportedMobileResult>
  exportDocx(): Promise<UnsupportedMobileResult>
  exportOdt(): Promise<UnsupportedMobileResult>
  exportHwp(): Promise<UnsupportedMobileResult>
  printDocument(): Promise<UnsupportedMobileResult>
}

export function createMobileMarkdownApi(
  client: MobileClient,
  options: MobileMarkdownApiOptions = {},
): MobileMarkdownApi {
  const maxInlineImageBytes = options.maxInlineImageBytes ?? MAX_MOBILE_INLINE_IMAGE_BYTES

  /** Per session: the envelope, the body as read and the bytes it was read from (spec 3.1). */
  const texts = createTextSessionStore()
  const remember = texts.remember
  const bytesFor = texts.bytesFor

  return {
    async readDocument(session) {
      const result = await client.readFileBytes(session.sessionId)
      return remember(session.sessionId, base64ToBytes(result.bytesBase64))
    },

    async openDocument(session, openOptions = {}) {
      const inlineMaxBytes = openOptions.inlineMaxBytes ?? DEFAULT_INLINE_TEXT_MAX_BYTES
      const chunkBytes = openOptions.chunkBytes ?? DEFAULT_TEXT_CHUNK_BYTES
      const transport = client.transport
      if (!transport) {
        const inline = await this.readDocument(session)
        return { kind: 'inline', ...inline }
      }
      let probe: TextProbeResponse
      try {
        probe = await invokeMobileCommand<TextProbeResponse>(transport, 'mobile_text_probe', {
          sessionId: session.sessionId,
          inlineMaxBytes,
        })
      } catch (err) {
        // Test stubs that only mock `mobile_read_file_bytes` throw INTERNAL_ERROR ("unexpected ...").
        // Real filesystem/permission/invalid errors propagate immediately.
        if (
          isMobileCommandError(err) &&
          err.code === 'INTERNAL_ERROR' &&
          err.detail?.includes('mobile_text_probe')
        ) {
          const inline = await this.readDocument(session)
          return { kind: 'inline', ...inline }
        }
        throw err
      }
      if (!probe || typeof probe.bytesBase64 !== 'string' || typeof probe.totalBytes !== 'number') {
        const inline = await this.readDocument(session)
        return { kind: 'inline', ...inline }
      }
      const prefixBytes = base64ToBytes(probe.bytesBase64)
      if (probe.inline) {
        return { kind: 'inline', ...remember(session.sessionId, prefixBytes) }
      }
      const header = detectTextChunkHeader(prefixBytes, probe.totalBytes)
      const source = createTextChunkSource({
        header,
        totalBytes: probe.totalBytes,
        chunkBytes,
        async readRange(offset, length) {
          const range = await invokeMobileCommand<TextRangeResponse>(
            transport,
            'mobile_text_read_range',
            {
              sessionId: session.sessionId,
              offset,
              length,
            },
          )
          return base64ToBytes(range.bytesBase64)
        },
      })
      return { kind: 'chunked', source }
    },

    openFromBytes(session, bytes) {
      return remember(session.sessionId, bytes)
    },

    async saveDocument(session, markdownText) {
      if (!session.writable || session.ephemeral) {
        throw new MobileCommandError({
          code: 'READ_ONLY_URI',
          messageKey: 'readonlyShareNotice',
          detail: 'Read-only or ephemeral URI requires Save As.',
        })
      }
      const bytes = bytesFor(session, markdownText)
      await client.saveFileBytes(session.sessionId, bytesToBase64(bytes))
      texts.written(session.sessionId, markdownText, bytes)
      await client.recoveryDiscard(session.docKey).catch(() => {})
      return { ok: true }
    },

    async saveAsDocument(session, suggestedName, markdownText) {
      const format = session?.format === 'txt' ? 'txt' : 'md'
      const bytes = bytesFor(session, markdownText)
      const nextSession = await client.saveAsFileBytes({
        sessionId: session?.sessionId,
        suggestedName,
        format,
        bytesBase64: bytesToBase64(bytes),
      })
      texts.written(nextSession.sessionId, markdownText, bytes, session)
      if (session && session.sessionId !== nextSession.sessionId) texts.forget(session.sessionId)
      if (session) {
        await client.recoveryDiscard(session.docKey).catch(() => {})
      }
      return nextSession
    },

    async saveConvertedHwpx(suggestedName, bytes) {
      // a new file: the open Markdown session stays the one the editor saves to
      return saveNewFile(client, { suggestedName, mime: WEB_EXPORT_MIME.hwpx, bytes })
    },

    async shareDocument(session, markdownText) {
      return client.shareFile({
        sessionId: session.sessionId,
        suggestedName: session.name,
        mode: 'edited',
        bytesBase64: bytesToBase64(bytesFor(session, markdownText)),
      })
    },

    async shareOriginalDocument(session) {
      return client.shareFile({
        sessionId: session.sessionId,
        suggestedName: session.name,
        mode: 'original',
      })
    },

    async writeRecovery(session, markdownText) {
      return client.recoveryWrite({
        docKey: session.docKey,
        format: session.format === 'txt' ? 'txt' : 'md',
        title: session.name,
        bytesBase64: bytesToBase64(bytesFor(session, markdownText)),
      })
    },

    async discardRecovery(docKey) {
      return client.recoveryDiscard(docKey)
    },

    insertInlineImage(input) {
      return inlineImageToMarkdown({ ...input, maxBytes: maxInlineImageBytes })
    },

    async listWikiNotes() {
      return []
    },
    async resolveWikiLinks() {
      return []
    },
    async wikiBacklinks() {
      return []
    },
    async wikiTags() {
      return []
    },
    async uploadImage() {
      return UNSUPPORTED_ON_MOBILE
    },
    async exportPdf() {
      return UNSUPPORTED_ON_MOBILE
    },
    async exportDocx() {
      return UNSUPPORTED_ON_MOBILE
    },
    async exportOdt() {
      return UNSUPPORTED_ON_MOBILE
    },
    async exportHwp() {
      return UNSUPPORTED_ON_MOBILE
    },
    async printDocument() {
      return UNSUPPORTED_ON_MOBILE
    },
  }
}

export interface MobileMarkdownEditorPort {
  readonly getMarkdown: () => string
  readonly setMarkdown: (next: string) => void
}

export interface MobileMarkdownSkillGate {
  readonly getMode: () => DocumentMode
  readonly getCapabilities: () => DocumentEditCapabilities
  readonly switchToEdit: () => void | Promise<void>
  readonly onAutoSwitchedToEdit?: (toolName: string) => void
  /** `places`: how many places the edit changed, for the change card in the user's language. */
  readonly onDocumentMutated?: (places: number, prevMarkdown: string, nextMarkdown: string) => void
}

const MOBILE_MARKDOWN_TOOLS: AgentToolDef[] = [
  {
    name: 'read_document',
    description: 'Read the full Markdown text of the open document.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'replace_text',
    description: 'Replace an exact text occurrence in the open Markdown document.',
    inputSchema: {
      type: 'object',
      properties: {
        find: { type: 'string', description: 'Exact text to replace.' },
        replace: { type: 'string', description: 'Replacement Markdown text.' },
        replaceAll: { type: 'boolean', description: 'Replace every occurrence when true.' },
      },
      required: ['find', 'replace'],
    },
  },
  {
    name: 'append_markdown',
    description: 'Append Markdown content to the end of the document.',
    inputSchema: {
      type: 'object',
      properties: {
        markdown: { type: 'string', description: 'Markdown block(s) to append.' },
      },
      required: ['markdown'],
    },
  },
  {
    name: 'replace_document',
    description: 'Replace the entire Markdown document with revised content.',
    inputSchema: {
      type: 'object',
      properties: {
        markdown: { type: 'string', description: 'Complete revised Markdown text.' },
      },
      required: ['markdown'],
    },
  },
]

const MARKDOWN_MUTATING_TOOLS = new Set(['replace_text', 'append_markdown', 'replace_document'])

const MOBILE_MARKDOWN_PROMPT = [
  brandText('You are the writing assistant inside GenOffice Mobile Markdown editor.', 'en'),
  'You may only inspect and edit the currently open Markdown document.',
  'Use read_document to inspect content, and replace_text, append_markdown, or replace_document for edits.',
  'Keep existing relative image links intact and never emit raw HTML tags.',
].join('\n')

export function createMobileMarkdownSkill(
  editor: MobileMarkdownEditorPort,
  gate: MobileMarkdownSkillGate,
): AgentSkill {
  // Fails closed before anything is sent: a document whose hidden spans cannot be
  // verified gets no skill at all (spec 4.4, 6.2).
  redactedMarkdownView(editor.getMarkdown())

  /** The model's view of the text as it is now; rebuilt on every read, throws when unverifiable. */
  const currentView = () => {
    const source = editor.getMarkdown()
    return { source, view: redactedMarkdownView(source) }
  }

  /**
   * Applies the model's edited view: mapped back to source when the document has
   * hidden spans (refused when a placeholder would change), as is otherwise.
   */
  const applyViewEdit = (
    prev: { source: string; view: MarkdownRedactedView },
    nextView: string,
    places: number,
    done: string,
    toolSummary: string,
    toolName: string,
  ): ToolExecution => {
    let next = nextView
    if (prev.view.spans.length > 0) {
      const restored = restoreRedactedEdit(prev.view, nextView)
      if (!restored.ok) return { output: restored.message, isError: true, summary: toolName }
      next = restored.source
    }
    editor.setMarkdown(next)
    gate.onDocumentMutated?.(places, prev.source, next)
    return { output: done, mutated: true, summary: toolSummary }
  }

  const baseSkill: AgentSkill = {
    id: 'mobile-markdown',
    get systemPrompt() {
      const base = MOBILE_MARKDOWN_PROMPT
      let labels: readonly string[] = []
      try {
        labels = redactedMarkdownView(editor.getMarkdown()).labels
      } catch {
        // buildContext and every tool refuse this document; the prompt holds no text either way
      }
      return labels.length > 0 ? `${base}\n\n${markdownPlaceholderInstruction(labels)}` : base
    },
    tools: MOBILE_MARKDOWN_TOOLS,
    buildContext() {
      const text = currentView().view.text
      const preview = text.length > 6000 ? `${text.slice(0, 6000)}\n...[truncated]` : text
      return `Current Markdown document (${text.length} chars):\n\n${preview}`
    },
    executeTool(call: AgentToolCall): ToolExecution {
      if (call.name === 'read_document') {
        return {
          output: currentView().view.text,
          mutated: false,
          summary: 'Read Markdown document',
        }
      }
      if (call.name === 'replace_text') {
        const find = typeof call.input.find === 'string' ? call.input.find : ''
        const replace = typeof call.input.replace === 'string' ? call.input.replace : ''
        const replaceAll = call.input.replaceAll === true
        if (!find) {
          return { output: 'Missing non-empty "find" text.', isError: true, summary: call.name }
        }
        const prev = currentView()
        const prevView = prev.view.text
        if (!prevView.includes(find)) {
          return { output: `Text not found: ${find}`, isError: true, summary: call.name }
        }
        // a function replacement: "$&" and the like in the model's text stay literal
        const rawNext = replaceAll
          ? prevView.split(find).join(replace)
          : prevView.replace(find, () => replace)
        const nextView = preserveRelativeImageLinks(prevView, rawNext)
        return applyViewEdit(
          prev,
          nextView,
          replaceAll ? prevView.split(find).length - 1 : 1,
          'Replaced text in document.',
          'Replace text',
          call.name,
        )
      }
      if (call.name === 'append_markdown') {
        const addition = typeof call.input.markdown === 'string' ? call.input.markdown : ''
        if (!addition.trim()) {
          return {
            output: 'Missing markdown content to append.',
            isError: true,
            summary: call.name,
          }
        }
        const prev = currentView()
        const prevView = prev.view.text
        const sep = prevView.endsWith('\n') || prevView.length === 0 ? '' : '\n\n'
        return applyViewEdit(
          prev,
          `${prevView}${sep}${addition}`,
          1,
          'Appended content to document.',
          'Append content',
          call.name,
        )
      }
      if (call.name === 'replace_document') {
        const rawNext = typeof call.input.markdown === 'string' ? call.input.markdown : ''
        const prev = currentView()
        const nextView = preserveRelativeImageLinks(prev.view.text, rawNext)
        return applyViewEdit(
          prev,
          nextView,
          1,
          'Updated full document.',
          'Update document',
          call.name,
        )
      }
      return { output: `Unknown tool: ${call.name}`, isError: true, summary: call.name }
    },
  }

  return wrapSkillWithViewEditGate(baseSkill, {
    isMutatingTool: (name) => MARKDOWN_MUTATING_TOOLS.has(name),
    getMode: gate.getMode,
    getCapabilities: gate.getCapabilities,
    switchToEdit: gate.switchToEdit,
    onAutoSwitchedToEdit: gate.onAutoSwitchedToEdit,
  })
}
