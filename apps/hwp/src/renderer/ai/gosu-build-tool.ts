/**
 * build_document: the Hangul editor's basic AI builds a whole new document
 * from a hangeul-gosu spec (the built-in skill) with the app's engine, which
 * runs in the main process (`window.hwpApi.gosuBuild`). Offered only while
 * the skill is listed and on for this editor (the bundled Python is there
 * and the person has not turned it off) and the window can build.
 *
 * The result never overwrites a document: it goes into this tab only when
 * the tab is empty and was never saved, else into a new untitled tab; a
 * rebuild in the same conversation replaces the earlier result only while
 * the person has neither edited nor saved it.
 *
 * Pictures reach a spec only as `{"image": "<id>"}`: the pictures attached
 * to this chat and those generate_image made with `insert: false` get ids
 * here, valid for this conversation; the build request carries id → path.
 */
import {
  skillStandsBack,
  skillUsedIn,
  userSkillEntriesOf,
  type AgentToolCall,
  type AgentToolDef,
  type ToolExecution,
} from '@genoffice/agent-core'
import { isGosuPictureName } from '../../shared/gosu-build'
import type {
  BuiltPlaceRequest,
  BuiltPlaceResult,
  GosuBuildRequest,
  GosuBuildResult,
} from '../../shared/gosu-build'

/** The name of the built-in skill whose engine the tool runs */
export const GOSU_SKILL_NAME = 'hangeul-gosu'
export const BUILD_DOCUMENT_TOOL_NAME = 'build_document'

export const BUILD_DOCUMENT_TOOL: AgentToolDef = {
  name: BUILD_DOCUMENT_TOOL_NAME,
  description:
    'Build a whole new Hangul document from a hangeul-gosu spec and open it: in this tab when it is empty, else in a new tab (the open document is never changed). Read the skill hangeul-gosu with use_skill first. The app fills the pages and checks the result; the answer gives the pages, the check counts and messages. Fix what it reports and call again.',
  inputSchema: {
    type: 'object',
    properties: {
      spec: {
        type: ['object', 'string'],
        description:
          'the spec as the skill hangeul-gosu describes it (preset, theme, blocks …): an object or its JSON text. A picture is only {"image": "<id>"} with an id the context lists, never a file path.',
      },
      name: {
        type: 'string',
        description: 'the file name to offer on the first save, without extension (the title)',
      },
    },
    required: ['spec'],
  },
}

/**
 * The routing lines of the system text while build_document is offered: they
 * stand where the lines sending a worksheet and a school office document to
 * their skills stand otherwise. A test paper keeps its skill and the editor tools.
 */
export const BUILD_ROUTE_LINES = [
  '- A test paper (시험지, 평가, 고사), from scratch or in a form that is open: read the skill hwp-exam-paper with use_skill before the first change, and follow it. A test paper or an exam draft (원안지, 중간·기말고사) is never made with build_document.',
  '- Any other new document written from scratch: see "Writing a new document" below. The look lines here are for what you write with the editor tools.',
].join('\n')

/** The section the system text gains while build_document is offered */
export const BUILD_DOCUMENT_NOTE = [
  '',
  '',
  '## Writing a new document',
  '- build_document builds a whole Hangul document from a hangeul-gosu spec with the app’s engine, which fills the pages and checks the result. Use it for a new 보고서, 계획서, 기안문, 공문, 가정통신문, 안내문, 소식지, 활동지 or 형성평가지, and documents like them. Before the first spec of a conversation, read the skill hangeul-gosu with use_skill and follow it: its samples and parts say how a spec is written.',
  '- When the person asks for a new document, decide by what is open:',
  '  1. The open document is a form for what is asked (a 기안문 form, an application form 신청서, a template with its headings): fill it with the editor tools (Filling in forms above, and the form lines below). Do not build.',
  '  2. The open document is empty: build; the result goes into this tab.',
  '  3. Anything else: build; the result opens in a new tab and the open document stays as it is.',
  '- A test paper or an exam draft is never built: use the skill hwp-exam-paper with the editor tools. A change to the open document (an edit, a format, proofreading) is made with the editor tools too.',
  '- Write only facts the person gave; leave the rest as [[○○]] and list them in your reply.',
  '- The answer gives the pages, whether they were filled, the check counts and the engine’s messages. Something to fix: correct the spec and call again. Things to review: judge each one; do not rebuild the same document again and again. Calling it again in this conversation replaces the earlier result while the person has neither edited nor saved it; otherwise the new one opens in a new tab.',
  '- Pictures: one the person attached to this chat, or one generate_image made with insert false, has an id (the context lists them). In a spec it is only {"image": "<id>"}, where a part takes a picture file. For a picture meant for a built document call generate_image with insert false: the open document is not changed.',
  '- After building, say in a sentence or two what was made, where it opened, and what is left to fill in or check.',
  '',
  '## Filling in a form of a school office',
  '- Keep the wording, numbering and layout of the form; a value the person did not give is ○○, and your reply lists them.',
  '- 기안문 (a draft for approval): item 1 is the ground, "1. 관련: …", a document named by its number with its date and its title in 「」; the matter starts at 2. Without a ground from the person, write "1. 관련: ○○" and say what usually goes there. A draft for internal approval states what the school means to do and stops there: never write "결재하여 주시기 바랍니다". "끝." follows the last line of the body or of the attachments after two spaces. The closing part (결문: the sender, the sign-off lines, 협조자, 시행·접수, address and phone) is lines of running text, not a table.',
].join('\n')

/**
 * Whether hangeul-gosu is on for this editor, from the window's skill list:
 * the app's own (built-in) skill, listed (so the bundled Python is there),
 * enabled, readable, not hidden, set for the Hangul editor and not pushed
 * back by another skill of the same name.
 */
export function gosuSkillOn(raw: unknown): boolean {
  const entries = userSkillEntriesOf(raw)
  return entries.some(
    (entry) =>
      entry.source === 'builtin' &&
      entry.name.toLowerCase() === GOSU_SKILL_NAME &&
      entry.enabled &&
      !entry.hidden &&
      !entry.unreadable &&
      skillUsedIn(entry.editors, 'hwp') &&
      !skillStandsBack(entry, entries, 'hwp'),
  )
}

/**
 * Whether build_document is offered in this run: the skill is on for this
 * editor, the window can build (its preload has the build call) and there is
 * a way to put the result into a tab.
 */
export function gosuBuildOffered(state: {
  skillOn: boolean
  canBuild: boolean
  canPlace: boolean
}): boolean {
  return state.skillOn && state.canBuild && state.canPlace
}

/** The local path of a `file://` address (a picture the generator stored); null for any other */
export function fileUrlPath(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'file:') return null
  let path: string
  try {
    path = decodeURIComponent(parsed.pathname)
  } catch {
    return null
  }
  if (parsed.host) return `\\\\${parsed.host}${path.replace(/\//g, '\\')}`
  // file:///C:/… is a Windows drive path
  if (/^\/[A-Za-z]:\//.test(path)) return path.slice(1).replace(/\//g, '\\')
  return path || null
}

interface PictureEntry {
  id: string
  path: string
  /** what the model is shown: the file name, or what was asked of the generator */
  label: string
}

/**
 * The picture ids of one conversation: a file keeps its id; ids run pic1,
 * pic2 … and start over with a new conversation.
 */
export class PictureIds {
  private byPath = new Map<string, PictureEntry>()
  private next = 1

  /** the id of this file, given now if it has none */
  idFor(path: string, label: string): string {
    const known = this.byPath.get(path)
    if (known) return known.id
    const entry = { id: `pic${this.next++}`, path, label }
    this.byPath.set(path, entry)
    return entry.id
  }

  list(): readonly PictureEntry[] {
    return [...this.byPath.values()]
  }

  /** id → path, for the build request */
  map(): Record<string, string> {
    return Object.fromEntries(this.list().map((entry) => [entry.id, entry.path]))
  }

  reset(): void {
    this.byPath.clear()
    this.next = 1
  }
}

/**
 * Give ids to the chat's attachments that a build can take: pictures only
 * (by the file name or, failing that, the path), never a PDF or another file.
 * The panel's order decides the numbering.
 */
export function addAttachedPictures(
  ids: PictureIds,
  names: readonly string[],
  pathOf: (name: string) => string | null | undefined,
): PictureIds {
  for (const name of names) {
    const path = pathOf(name)
    if (path && (isGosuPictureName(name) || isGosuPictureName(path))) ids.idFor(path, name)
  }
  return ids
}

/** The context lines naming the picture ids, or '' when there are none */
export function pictureIdsContext(ids: PictureIds): string {
  const entries = ids.list()
  if (entries.length === 0) return ''
  return [
    '## Pictures for build_document (id | picture)',
    ...entries.map((entry) => `${entry.id} | ${entry.label}`),
  ].join('\n')
}

/** Where this conversation's last result is: this tab, or another tab (its webContents id) */
export type BuiltSpot = { where: 'current' } | { where: 'tab'; tab: number }

/** What placing a result needs from the editor that asked for it */
export interface BuiltDocumentHost {
  /** the document has a file of its own (opened from one or saved) */
  hasFile(): boolean
  /** the document was saved since the last result went into it */
  saved(): boolean
  /** the editor holds edits since its document was loaded */
  editorDirty(): Promise<boolean>
  /** the text of the document, to tell an empty one */
  documentText(): Promise<string>
  /** the main process puts it where it may go */
  place(request: BuiltPlaceRequest): Promise<BuiltPlaceResult>
  /** this tab shows the built document */
  load(bytes: Uint8Array, name: string): Promise<void>
  /** tells the main process whether the load under `commit` worked; it marks the tab only then */
  settle(commit: string, loaded: boolean): Promise<void>
}

export type BuiltPlacement =
  | { ok: true; mode: 'current' | 'replaced' | 'new-tab'; spot: BuiltSpot; name: string }
  | { ok: false; error: string }

/**
 * Puts a built document where it may go: into this tab when it is empty and
 * never saved, or over this conversation's earlier result in it when nobody
 * edited or saved that since; over the earlier result in another tab while
 * that one is untouched; else into a new tab. The main process checks again
 * with what it knows and opens a new tab when the tab changed meanwhile.
 */
export async function placeBuiltDocument(
  host: BuiltDocumentHost,
  bytes: Uint8Array,
  name: string,
  earlier: BuiltSpot | null,
): Promise<BuiltPlacement> {
  let current: BuiltPlaceRequest['current'] = null
  try {
    const dirty = await host.editorDirty()
    if (earlier?.where === 'current') {
      if (!dirty && !host.saved()) current = 'own-result'
    } else if (!dirty && !host.hasFile() && (await host.documentText()).trim() === '') {
      current = 'blank'
    }
  } catch {
    // an editor that cannot answer is not taken to be empty
    current = null
  }
  const replaceTab = earlier?.where === 'tab' ? earlier.tab : null
  const result = await host.place({ bytes, name, current, replaceTab })
  if (!result.ok) return result
  if (result.mode === 'current') {
    try {
      await host.load(bytes, result.name)
    } catch (error) {
      // the tab keeps its title and state; the AI hears the build could not be shown
      await host.settle(result.commit, false).catch(() => {})
      const why = error instanceof Error && error.message ? `: ${error.message}` : ''
      return { ok: false, error: `the built document could not be shown in this tab${why}` }
    }
    await host.settle(result.commit, true)
    return { ok: true, mode: 'current', spot: { where: 'current' }, name: result.name }
  }
  return { ok: true, mode: result.mode, spot: { where: 'tab', tab: result.tab }, name: result.name }
}

/** What build_document needs from the panel */
export interface GosuBuildDeps {
  /** live: hangeul-gosu is on for this editor and the window can build */
  offered(): boolean
  build(request: GosuBuildRequest): Promise<GosuBuildResult>
  cancel(token: string): Promise<boolean>
  /** put the result where it may go (see placeBuiltDocument) */
  place(bytes: Uint8Array, name: string, earlier: BuiltSpot | null): Promise<BuiltPlacement>
}

/** The text of a spec argument: an object as JSON, a string as given */
export function specText(spec: unknown): string | null {
  if (typeof spec === 'string') return spec.trim() ? spec : null
  if (spec && typeof spec === 'object' && !Array.isArray(spec)) return JSON.stringify(spec)
  return null
}

const MAX_MESSAGES = 30
const MAX_MESSAGE_CHARS = 400

function messageLines(messages: readonly string[]): string {
  const shown = messages
    .slice(0, MAX_MESSAGES)
    .map((line) =>
      line.length > MAX_MESSAGE_CHARS ? `- ${line.slice(0, MAX_MESSAGE_CHARS)}…` : `- ${line}`,
    )
  if (shown.length === 0) return ''
  const rest = messages.length > shown.length ? `\n(${messages.length - shown.length} more)` : ''
  return `\nMessages:\n${shown.join('\n')}${rest}`
}

const FAILURE_ADVICE: Record<string, string> = {
  unavailable:
    'Building is not available now. Write the document with the editor tools instead, as the system text says for writing from scratch.',
  'invalid-request': 'The call could not be sent as given.',
  'invalid-spec': 'The spec is not a JSON object. Pass the spec as an object (or its JSON text).',
  'rejected-paths':
    'The spec holds file paths or data-file reads, which are refused. Take them out; a picture is only {"image": "<id>"} with an id the context lists.',
  'unknown-image':
    'The spec names a picture id this conversation does not have. Use only the ids the context lists.',
  'bad-image': 'A picture of the spec could not be read. Leave it out or use another one.',
  'build-failed': 'The engine could not build the document. Fix the spec by the messages.',
  failed: 'The app could not run the build.',
}

/** The id list for an answer about pictures */
function knownIds(ids: PictureIds): string {
  const list = ids.list().map((entry) => entry.id)
  return list.length > 0 ? ` Ids there are: ${list.join(', ')}.` : ' No picture has an id yet.'
}

/** One build_document call; the run's stop cancels the build */
export async function runBuildDocument(
  call: AgentToolCall,
  signal: AbortSignal | undefined,
  deps: GosuBuildDeps,
  pictures: PictureIds,
  state: { earlier: BuiltSpot | null; seq: number },
  summary: (name: string) => string,
): Promise<ToolExecution> {
  const fail = (output: string): ToolExecution => ({
    output,
    isError: true,
    summary: summary(GOSU_SKILL_NAME),
  })
  const spec = specText(call.input.spec)
  if (spec === null) return fail('spec must be the spec object (or its JSON text)')
  if (signal?.aborted) return fail('Stopped by the user; nothing was built.')
  const token = `build-${Date.now()}-${++state.seq}`
  const onAbort = () => void deps.cancel(token).catch(() => false)
  signal?.addEventListener('abort', onAbort, { once: true })
  let result: GosuBuildResult
  try {
    result = await deps.build({ token, spec, images: pictures.map() })
  } catch (error) {
    return fail(
      `The build could not run: ${error instanceof Error ? error.message : String(error)}`,
    )
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  if (signal?.aborted || (!result.ok && result.reason === 'cancelled')) {
    return fail('Stopped by the user; nothing was built and no document was opened.')
  }
  if (!result.ok) {
    const keys = result.keys && result.keys.length > 0 ? ` At: ${result.keys.join(', ')}.` : ''
    const ids = result.reason === 'unknown-image' ? knownIds(pictures) : ''
    return fail(
      `Not built (${result.reason}).${keys}${ids} ${FAILURE_ADVICE[result.reason] ?? ''}`.trim() +
        messageLines(result.messages),
    )
  }
  const name = typeof call.input.name === 'string' ? call.input.name : ''
  const placed = await deps.place(result.bytes, name, state.earlier)
  if (!placed.ok) return fail(`Built, but the document could not be opened: ${placed.error}`)
  state.earlier = placed.spot
  const where =
    placed.mode === 'current'
      ? 'It is now the document of this tab, unsaved.'
      : placed.mode === 'replaced'
        ? 'It replaced the earlier result in its tab, unsaved.'
        : 'It opened in a new tab, unsaved; the document open here was not changed.'
  const pages =
    result.pages === null
      ? 'Pages: unknown.'
      : `Pages: ${result.pages}${result.pages_from === 'estimate' ? ' (estimated)' : ''}.`
  const check = result.check
    ? `Check: ${result.check.must_fix} to fix, ${result.check.to_review} to review.`
    : 'Check: its result could not be read.'
  return {
    output:
      [
        `Built "${placed.name}". ${where}`,
        `${pages} Pages filled: ${result.fitted ? 'yes' : 'no'}. ${check}`,
      ].join('\n') + messageLines(result.messages),
    // this tab's document is another one now; elsewhere nothing here changed
    mutated: placed.mode === 'current',
    summary: summary(placed.name),
  }
}
