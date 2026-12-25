/**
 * Persistent in-memory search session store for mobile multi-document folder search.
 *
 * Lives outside React component state so opening a document from a search hit and pressing Back
 * restores the exact search screen, results, expanded documents, and scroll offset without
 * re-scanning.
 */
import type { MobileClient, MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import {
  cancelDocSearch,
  getDocSearchPage,
  getSearchPresets,
  listenDocSearchEvents,
  saveSearchPresets,
  startDocSearch,
  type DocSearchEvent,
  type KeywordPreset,
  type SearchDocResult,
  type SearchProgress,
  type SearchQueryMode,
  type SearchScope,
  type SkippedDoc,
} from '@genoffice/mobile-bridge/search'
import { PdfSearchQueue } from './pdfSearchClient'

export interface DocSearchState {
  readonly open: boolean
  readonly scope: SearchScope
  readonly terms: readonly string[]
  readonly inputDraft: string
  readonly mode: SearchQueryMode
  readonly ignoreWhitespace: boolean
  readonly wholeWord: boolean
  readonly caseSensitive: boolean
  readonly formats: readonly MobileDocFormat[]
  readonly presets: readonly KeywordPreset[]
  readonly jobId: string | null
  readonly progress: SearchProgress | null
  readonly results: readonly SearchDocResult[]
  readonly skipped: readonly SkippedDoc[]
  readonly selectedDocId: string | null
  readonly scrollTop: number
  readonly loadingMoreDocId: string | null
}

const INITIAL_STATE: DocSearchState = {
  open: false,
  scope: { kind: 'allFolders' },
  terms: [],
  inputDraft: '',
  mode: 'or',
  ignoreWhitespace: false,
  wholeWord: false,
  caseSensitive: false,
  formats: [],
  presets: [],
  jobId: null,
  progress: null,
  results: [],
  skipped: [],
  selectedDocId: null,
  scrollTop: 0,
  loadingMoreDocId: null,
}

let state: DocSearchState = INITIAL_STATE
const listeners = new Set<() => void>()
let unlistenPromise: Promise<() => void> | null = null
let activeClient: MobileClient | null = null
let pdfQueue: PdfSearchQueue | null = null
let startSeq = 0
let startingSearch = false
let bufferedEvents: DocSearchEvent[] = []
const terminalJobIds = new Set<string>()
let cleanedStaleOnAttach = false

function emit(): void {
  for (const fn of listeners) fn()
}

function setState(
  patch: Partial<DocSearchState> | ((prev: DocSearchState) => DocSearchState),
): void {
  state = typeof patch === 'function' ? patch(state) : { ...state, ...patch }
  emit()
}

export function subscribeDocSearch(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getDocSearchSnapshot(): DocSearchState {
  return state
}

export function resetDocSearchStoreForTest(): void {
  pdfQueue?.dispose()
  pdfQueue = null
  activeClient = null
  unlistenPromise = null
  startSeq = 0
  startingSearch = false
  bufferedEvents = []
  terminalJobIds.clear()
  cleanedStaleOnAttach = false
  state = INITIAL_STATE
  emit()
}

/**
 * Cancels any orphaned backend search jobs left over if the WebView was reloaded or killed
 * mid-search without an explicit `cancel`. Runs once per WebView lifetime.
 */
export function cancelStaleDocSearchesOnAttach(client: MobileClient): void {
  if (cleanedStaleOnAttach) return
  cleanedStaleOnAttach = true
  if (state.jobId) return
  void cancelDocSearch(client).catch(() => {})
}

function isTerminalPhase(phase: SearchProgress['phase'] | undefined): boolean {
  return phase === 'done' || phase === 'cancelled' || phase === 'error'
}

function handleEvent(ev: DocSearchEvent): void {
  if (startingSearch) {
    bufferedEvents.push(ev)
    return
  }
  const curJobId = state.jobId
  if (!curJobId) return

  if (ev.type === 'finished') {
    if (ev.progress.jobId !== curJobId) return
    terminalJobIds.add(curJobId)
    if (ev.progress.phase === 'cancelled') {
      pdfQueue?.cancel(curJobId)
    }
    setState({ progress: ev.progress })
    return
  }

  // Drop any late events arriving after a job was cancelled or finished.
  if (terminalJobIds.has(curJobId) || isTerminalPhase(state.progress?.phase)) {
    return
  }

  if (ev.type === 'progress') {
    if (ev.progress.jobId !== curJobId) return
    setState({ progress: ev.progress })
    return
  }
  if (ev.type === 'docResult') {
    if (ev.jobId !== curJobId) return
    setState((prev) => {
      const exists = prev.results.some((r) => r.docId === ev.doc.docId)
      const nextResults = exists
        ? prev.results.map((r) => (r.docId === ev.doc.docId ? ev.doc : r))
        : [...prev.results, ev.doc]
      return {
        ...prev,
        results: nextResults,
        selectedDocId: prev.selectedDocId ?? ev.doc.docId,
      }
    })
    return
  }
  if (ev.type === 'skipped') {
    if (ev.jobId !== curJobId) return
    setState((prev) => {
      if (prev.skipped.some((s) => s.docId === ev.skipped.docId)) return prev
      return { ...prev, skipped: [...prev.skipped, ev.skipped] }
    })
    return
  }
  if (ev.type === 'pdfNeeded') {
    if (ev.jobId !== curJobId) return
    pdfQueue?.enqueue(ev.pdf)
    return
  }
}

async function ensureListener(client: MobileClient): Promise<void> {
  if (activeClient !== client) {
    if (unlistenPromise) {
      const unlisten = await unlistenPromise.catch(() => null)
      unlisten?.()
      unlistenPromise = null
    }
    pdfQueue?.dispose()
    activeClient = client
    pdfQueue = new PdfSearchQueue(client)
  }
  if (!unlistenPromise) {
    unlistenPromise = listenDocSearchEvents(client, handleEvent)
  }
  await unlistenPromise
}

export function openDocSearch(scope?: SearchScope): void {
  setState((prev) => ({
    ...prev,
    open: true,
    scope: scope ?? prev.scope,
  }))
}

export function closeDocSearch(): void {
  setState({ open: false })
}

export function setDocSearchScope(scope: SearchScope): void {
  setState({ scope })
}

export function setDocSearchInputDraft(inputDraft: string): void {
  setState({ inputDraft })
}

/**
 * Splits comma-, newline-, or space-separated input into trimmed non-empty keyword tokens,
 * preserving double-quoted phrases (`"손해 배상"`).
 */
export function parseTermTokens(raw: string): string[] {
  const tokens: string[] = []
  const re = /"([^"]+)"|([^,\s]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    const tok = (m[1] ?? m[2] ?? '').trim()
    if (tok.length > 0) tokens.push(tok)
  }
  return tokens
}

export function addDocSearchTerms(raw: string): readonly string[] {
  const added = parseTermTokens(raw)
  if (added.length === 0) return state.terms
  const next = [...state.terms]
  for (const token of added) {
    if (!next.includes(token)) next.push(token)
  }
  setState({ terms: next, inputDraft: '' })
  return next
}

export function removeDocSearchTerm(term: string): void {
  setState((prev) => ({ ...prev, terms: prev.terms.filter((t) => t !== term) }))
}

export function setDocSearchOptions(
  patch: Partial<
    Pick<DocSearchState, 'mode' | 'ignoreWhitespace' | 'wholeWord' | 'caseSensitive' | 'formats'>
  >,
): void {
  setState(patch)
}

export function setDocSearchSelectedDoc(docId: string | null): void {
  setState({ selectedDocId: docId })
}

export function setDocSearchScrollTop(scrollTop: number): void {
  // Update silently without triggering React re-renders on every scroll tick.
  state = { ...state, scrollTop }
}

export async function loadDocSearchPresets(client: MobileClient): Promise<void> {
  try {
    const presets = await getSearchPresets(client)
    setState({ presets })
  } catch {
    // ignore preset load errors
  }
}

export async function saveCurrentDocSearchPreset(
  client: MobileClient,
  name: string,
): Promise<boolean> {
  const trimmed = name.trim()
  const effectiveTerms = effectiveSearchTerms()
  if (!trimmed || effectiveTerms.length === 0) return false
  const nextPreset: KeywordPreset = {
    id: `preset-${Date.now()}`,
    name: trimmed,
    terms: effectiveTerms,
    mode: state.mode,
    ignoreWhitespace: state.ignoreWhitespace,
    wholeWord: state.wholeWord,
    createdAt: Date.now(),
  }
  const nextList = [nextPreset, ...state.presets.filter((p) => p.name !== trimmed)].slice(0, 24)
  try {
    const saved = await saveSearchPresets(client, nextList)
    setState({ presets: saved })
    return true
  } catch {
    return false
  }
}

export async function deleteDocSearchPreset(client: MobileClient, id: string): Promise<void> {
  const nextList = state.presets.filter((p) => p.id !== id)
  try {
    const saved = await saveSearchPresets(client, nextList)
    setState({ presets: saved })
  } catch {
    // ignore
  }
}

export function applyDocSearchPreset(preset: KeywordPreset): void {
  setState({
    terms: [...preset.terms],
    inputDraft: '',
    mode: preset.mode,
    ignoreWhitespace: preset.ignoreWhitespace,
    wholeWord: preset.wholeWord,
  })
}

export function effectiveSearchTerms(): string[] {
  const combined = [...state.terms]
  for (const token of parseTermTokens(state.inputDraft)) {
    if (!combined.includes(token)) combined.push(token)
  }
  return combined
}

export async function runDocSearch(
  client: MobileClient,
  overrideTerms?: readonly string[],
): Promise<void> {
  const terms = overrideTerms ? [...overrideTerms] : effectiveSearchTerms()
  if (terms.length === 0) return

  await ensureListener(client)

  // Cancel any active search before starting a new one, and prune old terminal IDs.
  if (state.jobId) {
    pdfQueue?.cancel(state.jobId)
    void cancelDocSearch(client, state.jobId).catch(() => {})
  }
  terminalJobIds.clear()

  const includeTerms: string[] = []
  const excludeTerms: string[] = []
  for (const tok of terms) {
    if (tok.startsWith('-') && tok.length > 1) {
      const cleaned = tok.slice(1).trim()
      if (cleaned && !excludeTerms.includes(cleaned)) excludeTerms.push(cleaned)
    } else if (!includeTerms.includes(tok)) {
      includeTerms.push(tok)
    }
  }
  if (includeTerms.length === 0) return

  const mySeq = ++startSeq
  startingSearch = true
  bufferedEvents = []

  setState({
    jobId: null,
    terms,
    inputDraft: '',
    results: [],
    skipped: [],
    selectedDocId: null,
    scrollTop: 0,
    progress: {
      jobId: '',
      phase: 'walking',
      totalFiles: 0,
      scannedFiles: 0,
      matchedDocs: 0,
      totalHits: 0,
      skippedCount: 0,
      elapsedMs: 0,
    },
  })

  try {
    const resp = await startDocSearch(client, {
      scope: state.scope,
      terms: includeTerms,
      rawQuery: terms.join(', '),
      options: {
        mode: state.mode,
        wholeWord: state.wholeWord,
        ignoreWhitespace: state.ignoreWhitespace,
        caseSensitive: state.caseSensitive,
        formats: state.formats.length > 0 ? state.formats : undefined,
        ...(excludeTerms.length > 0 ? { excludeTerms } : {}),
      },
    })
    if (mySeq !== startSeq) {
      // Superseded by a newer search while this invoke was in flight.
      void cancelDocSearch(client, resp.jobId).catch(() => {})
      return
    }
    setState((prev) => ({
      ...prev,
      jobId: resp.jobId,
      progress: prev.progress ? { ...prev.progress, jobId: resp.jobId } : null,
    }))
    startingSearch = false
    const pending = bufferedEvents
    bufferedEvents = []
    for (const ev of pending) {
      handleEvent(ev)
    }
  } catch (err) {
    if (mySeq !== startSeq) return
    startingSearch = false
    bufferedEvents = []
    setState({
      jobId: null,
      progress: {
        jobId: '',
        phase: 'error',
        totalFiles: 0,
        scannedFiles: 0,
        matchedDocs: 0,
        totalHits: 0,
        skippedCount: 0,
        elapsedMs: 0,
        errorMessage: err instanceof Error ? err.message : String(err),
      },
    })
  }
}

export async function stopDocSearch(client: MobileClient): Promise<void> {
  const jobId = state.jobId
  if (!jobId) return
  terminalJobIds.add(jobId)
  pdfQueue?.cancel(jobId)
  setState((prev) =>
    prev.jobId === jobId && prev.progress && !isTerminalPhase(prev.progress.phase)
      ? { ...prev, progress: { ...prev.progress, phase: 'cancelled' } }
      : prev,
  )
  try {
    await cancelDocSearch(client, jobId)
  } catch {
    // ignore
  }
}

export async function loadMoreHitsForDoc(client: MobileClient, docId: string): Promise<void> {
  const jobId = state.jobId
  if (!jobId || state.loadingMoreDocId === docId) return
  const doc = state.results.find((r) => r.docId === docId)
  if (!doc || doc.hits.length >= doc.hitCount) return

  setState({ loadingMoreDocId: docId })
  try {
    const page = await getDocSearchPage(client, jobId, docId, doc.hits.length, 50)
    setState((prev) => ({
      ...prev,
      loadingMoreDocId: null,
      results: prev.results.map((r) =>
        r.docId === docId ? { ...r, hits: [...r.hits, ...page.hits] } : r,
      ),
    }))
  } catch {
    setState({ loadingMoreDocId: null })
  }
}
