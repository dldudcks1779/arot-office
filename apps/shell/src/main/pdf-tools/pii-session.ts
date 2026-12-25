/**
 * The PII review session the PDF tools window owns one of per window (spec C7).
 *
 * It keeps what the renderer may never see — each candidate's original value,
 * character offsets and rectangles — and the marker table that ties one value to
 * one marker across every file. Everything handed out here is a row for the review
 * table: no path, no rectangle, no page text, no original value.
 *
 * Electron-free and file-free on purpose: the window wires it to the job process and
 * the document bytes, and a test can drive it without either. The table lives in
 * memory only; nothing in this module touches a disk.
 */
import { randomUUID } from 'node:crypto'
import { PseudonymVault } from '@genoffice/agent-core/pseudonym-vault'
import { shownValue } from '../../../../pdf/src/main/pii-mask'
import type {
  PiiCandidate,
  PiiMappingEntry,
  PiiMarkerTables,
  PiiPageNote,
} from '../../../../pdf/src/main/pii-mask'
import type { Rect4 } from '../../../../pdf/src/main/pii-boxes'
import type {
  PdfPiiCandidateRow,
  PdfPiiFileRow,
  PdfPiiKind,
  PdfPiiSettings,
  PdfPiiState,
} from '../../shared/pdf-tools-api'

/** Kinds the review table offers by default; `classNo` stays off until asked for. */
const DEFAULT_KINDS: readonly PdfPiiKind[] = [
  'rrn',
  'phone',
  'email',
  'card',
  'account',
  'bizno',
  'name',
  'address',
  'other_id',
  'custom',
]

/** A found candidate plus the review state only this process knows. */
interface Row extends PiiCandidate {
  picked: boolean
  /** the person drew this rectangle by hand */
  direct?: boolean
}

interface FileRecord {
  fileId: string
  inputId: string
  name: string
  pageCount: number
  status: 'found' | 'rejected' | 'failed'
  reason?: PdfPiiFileRow['reason']
  candidates: Row[]
  noTextPages: number[]
}

/** What the window needs to call back into the session for one input id. */
export interface PiiFileInfo {
  fileId: string
  inputId: string
  name: string
  pageCount: number
  status: 'found' | 'rejected' | 'failed'
  reason?: PdfPiiFileRow['reason']
}

export interface PiiFoundInput {
  pageCount: number
  candidates: readonly PiiCandidate[]
  pageNotes: readonly PiiPageNote[]
}

export interface PiiRegionInput {
  /** 0-based page index inside the file */
  pageIndex: number
  /** Character offsets; -1 when the rectangle covers no text (a picture). */
  start: number
  end: number
  /** the page text the drawn rectangle covers, already trimmed; empty over a picture */
  value: string
  /**
   * the rectangle as drawn, in PDF points. Kept on every drawn row: a row with text
   * erases its characters and the drawn area, so a picture under the text layer goes too
   */
  rect?: Rect4
}

export type PiiAddRegionResult =
  { ok: true; id: string } | { ok: false; reason: 'not-found' | 'range' | 'no-text' | 'overlap' }

export type PiiUnmaskResult = { ok: true; text: string; unknown: number } | { ok: false }

const defaultSettings = (): PdfPiiSettings => ({
  kinds: [...DEFAULT_KINDS],
  strict: false,
  names: [],
  classNo: false,
})

/** One file's kept candidates, stripped of the review-only fields `maskPii` does not read. */
function toCandidate(row: Row): PiiCandidate {
  return {
    id: row.id,
    fileId: row.fileId,
    kind: row.kind,
    pageIndex: row.pageIndex,
    start: row.start,
    end: row.end,
    value: row.value,
    rects: row.rects,
    ...(row.rect ? { rect: row.rect } : {}),
    ...(row.direct ? { direct: true } : {}),
    context: row.context,
    weak: row.weak,
    occurrences: row.occurrences,
    ...(row.term !== undefined ? { term: row.term } : {}),
    ...(row.givenName ? { givenName: true } : {}),
    ...(row.doubtful ? { doubtful: true } : {}),
  }
}

export class PiiSession {
  /** Names the session in every candidate id, so an id cannot be guessed. */
  readonly id: string
  private currentVault = new PseudonymVault()
  private readonly classMarkers = new Map<string, string>()
  private readonly directMarkers = new Map<string, string>()
  private files: FileRecord[] = []
  private readonly ids = new Map<string, { row: Row; file: FileRecord }>()
  private counter = 0
  private settingsValue = defaultSettings()
  private readonly mapping = new Map<string, string>()
  /** opaque per-value ids, so the renderer can say "this value everywhere" without the value */
  private readonly groups = new Map<string, string>()
  private groupSeq = 0

  constructor(options: { id?: string } = {}) {
    this.id = options.id ?? randomUUID()
  }

  /** The one vault this session's files share: a value keeps its marker everywhere. */
  get vault(): PseudonymVault {
    return this.currentVault
  }

  /**
   * Marker tables for the kinds the vault cannot hold, shared by every file in the
   * session: a class number and a hand-drawn value keep one marker too.
   */
  get markers(): PiiMarkerTables {
    return { classNo: this.classMarkers, direct: this.directMarkers }
  }

  get settings(): PdfPiiSettings {
    return {
      kinds: [...this.settingsValue.kinds],
      strict: this.settingsValue.strict,
      names: [...this.settingsValue.names],
      classNo: this.settingsValue.classNo,
    }
  }

  /** The roster and the chosen kinds; they survive more files and only `clear()` drops them. */
  setSettings(next: PdfPiiSettings): void {
    const names = next.names.map((name) => name.trim()).filter((name) => name !== '')
    this.settingsValue = {
      kinds: [...next.kinds],
      strict: next.strict === true,
      names: [...new Set(names)],
      classNo: next.classNo === true,
    }
  }

  /** Add a picked input once; the same input id keeps its file and its candidates. */
  addFile(file: { inputId: string; name: string }, fileId?: string): string {
    const known = this.fileForInput(file.inputId)
    if (known) return known.fileId
    const id = fileId ?? randomUUID()
    this.files.push({
      fileId: id,
      inputId: file.inputId,
      name: file.name,
      pageCount: 0,
      status: 'found',
      candidates: [],
      noTextPages: [],
    })
    return id
  }

  fileIdForInput(inputId: string): string | null {
    return this.fileForInput(inputId)?.fileId ?? null
  }

  fileInfo(fileId: string): PiiFileInfo | null {
    const file = this.fileById(fileId)
    if (!file) return null
    return {
      fileId: file.fileId,
      inputId: file.inputId,
      name: file.name,
      pageCount: file.pageCount,
      status: file.status,
      ...(file.reason ? { reason: file.reason } : {}),
    }
  }

  /** Replace what a find reported for one file: re-finding drops the old picks. */
  setFound(fileId: string, found: PiiFoundInput): boolean {
    const file = this.fileById(fileId)
    if (!file) return false
    this.forget(file)
    file.pageCount = Number.isInteger(found.pageCount) ? found.pageCount : 0
    file.status = 'found'
    delete file.reason
    file.noTextPages = found.pageNotes.map((note) => note.pageIndex)
    file.candidates = found.candidates.map((candidate) => {
      const row: Row = {
        id: this.nextId(fileId),
        fileId,
        kind: candidate.kind,
        pageIndex: candidate.pageIndex,
        start: candidate.start,
        end: candidate.end,
        value: candidate.value,
        rects: candidate.rects,
        context: candidate.context,
        weak: candidate.weak,
        occurrences: candidate.occurrences,
        ...(candidate.term !== undefined ? { term: candidate.term } : {}),
        ...(candidate.givenName ? { givenName: true } : {}),
        ...(candidate.doubtful ? { doubtful: true } : {}),
        // A given name that is an everyday word too waits for the person's own tick.
        picked: candidate.doubtful !== true,
      }
      this.ids.set(row.id, { row, file })
      return row
    })
    return true
  }

  /** The file cannot be searched at all (a form, or a lock that was not lifted). */
  setRefused(fileId: string, reason: 'form' | 'encrypted'): boolean {
    const file = this.fileById(fileId)
    if (!file) return false
    this.forget(file)
    file.status = 'rejected'
    file.reason = reason
    file.candidates = []
    file.noTextPages = []
    return true
  }

  /** The file was searched and could not be read: no candidates, and it says why. */
  setFailed(fileId: string, reason: 'unreadable' | 'failed' = 'failed'): boolean {
    const file = this.fileById(fileId)
    if (!file) return false
    this.forget(file)
    file.status = 'failed'
    file.reason = reason
    file.candidates = []
    file.noTextPages = []
    return true
  }

  /** The review table's whole view: rows only, never a path, rectangle, offset or value. */
  state(): PdfPiiState {
    return {
      sessionId: this.id,
      settings: this.settings,
      files: this.files.map((file) => ({
        fileId: file.fileId,
        inputId: file.inputId,
        name: file.name,
        pageCount: file.pageCount,
        status: file.status,
        ...(file.reason ? { reason: file.reason } : {}),
        candidates: file.candidates.map((row) => this.rowFor(row)),
        noTextPages: [...file.noTextPages],
      })),
    }
  }

  /** The original value of exactly the rows asked for; unknown or foreign ids refuse all. */
  reveal(
    ids: readonly string[],
  ): { ok: true; values: { id: string; value: string }[] } | { ok: false } {
    const values: { id: string; value: string }[] = []
    for (const id of ids) {
      const hit = this.ids.get(id)
      if (!hit) return { ok: false }
      values.push({ id, value: hit.row.value })
    }
    return { ok: true, values }
  }

  /**
   * Apply the renderer's checked rows. Only files named by input id may change;
   * any id outside them refuses the whole call and leaves every check as it was.
   */
  setPicked(ids: readonly string[], inputIds: readonly string[]): boolean {
    const allowed = new Set<FileRecord>()
    for (const inputId of inputIds) {
      const file = this.fileForInput(inputId)
      if (file) allowed.add(file)
    }
    const picked = new Set<string>()
    for (const id of ids) {
      const hit = this.ids.get(id)
      if (!hit || !allowed.has(hit.file)) return false
      picked.add(id)
    }
    for (const file of allowed) {
      for (const row of file.candidates) row.picked = picked.has(row.id)
    }
    return true
  }

  /** The kept candidates of these files, as `maskPii` takes them. */
  candidatesForPicked(inputIds: readonly string[]): PiiCandidate[] {
    return this.filesFor(inputIds).flatMap((file) =>
      file.candidates.filter((row) => row.picked).map(toCandidate),
    )
  }

  /** The rows the person left out: `maskPii` lets a picked value remain only there. */
  candidatesLeftOut(inputIds: readonly string[]): PiiCandidate[] {
    return this.filesFor(inputIds).flatMap((file) =>
      file.candidates.filter((row) => !row.picked).map(toCandidate),
    )
  }

  /** Kept rows with their review state; the window uses this to count a file. */
  pickedFor(inputIds: readonly string[]): PiiCandidate[] {
    return this.candidatesForPicked(inputIds)
  }

  /** The deduplicated values of kept rows only: a cleared row is not in this list. */
  valuesForPicked(inputIds: readonly string[]): string[] {
    const seen = new Set<string>()
    const values: string[] = []
    for (const candidate of this.candidatesForPicked(inputIds)) {
      if (candidate.value === '') continue
      if (seen.has(candidate.value)) continue
      seen.add(candidate.value)
      values.push(candidate.value)
    }
    return values
  }

  /**
   * The rows of one file that hold any of these values (optionally on one 1-based
   * page), so a failure can point at them in the table without naming the value.
   */
  idsForValues(inputId: string, values: readonly string[], page?: number): string[] {
    const file = this.fileForInput(inputId)
    if (!file || values.length === 0) return []
    const wanted = new Set(values)
    return file.candidates
      .filter(
        (row) =>
          (wanted.has(row.value) || (row.term !== undefined && wanted.has(row.term))) &&
          (page === undefined || row.pageIndex + 1 === page),
      )
      .map((row) => row.id)
  }

  /** A rectangle the person drew: one direct `custom` candidate, kept at once. */
  addRegion(fileId: string, region: PiiRegionInput): PiiAddRegionResult {
    const file = this.fileById(fileId)
    if (!file) return { ok: false, reason: 'not-found' }
    if (
      !Number.isInteger(region.pageIndex) ||
      region.pageIndex < 0 ||
      region.pageIndex >= file.pageCount
    ) {
      return { ok: false, reason: 'range' }
    }
    const value = region.value.trim()
    if (value === '') {
      // A rectangle over a picture or an empty space: nothing to write into the text
      // result, but the drawn area still needs erasing (spec R4). The rectangle is the
      // candidate's only geometry, so the person's coordinates are kept as drawn.
      const rect = region.rect
      if (
        !rect ||
        !rect.every((n) => Number.isFinite(n)) ||
        rect[2] <= rect[0] ||
        rect[3] <= rect[1]
      ) {
        return { ok: false, reason: 'no-text' }
      }
      const row: Row = {
        id: this.nextId(fileId),
        fileId,
        kind: 'custom',
        pageIndex: region.pageIndex,
        start: -1,
        end: -1,
        value: '',
        rects: [],
        rect,
        context: '',
        weak: false,
        occurrences: 1,
        picked: true,
        direct: true,
      }
      file.candidates.push(row)
      this.ids.set(row.id, { row, file })
      return { ok: true, id: row.id }
    }
    if (
      !Number.isInteger(region.start) ||
      !Number.isInteger(region.end) ||
      region.start < 0 ||
      region.end <= region.start
    ) {
      return { ok: false, reason: 'no-text' }
    }
    // Two spans that only partly overlap cannot both become one marker: the later one
    // is skipped and the rest of its value would stay in the pseudonym text. Refuse
    // the drawn area and point the person at the found row instead (spec R10).
    const clash = file.candidates.some(
      (row) =>
        row.pageIndex === region.pageIndex &&
        row.start >= 0 &&
        row.start < region.end &&
        region.start < row.end,
    )
    if (clash) return { ok: false, reason: 'overlap' }
    // The drawn area is kept as well as the span: the characters give the marker, the
    // rectangle gives the ink (a photo, a stamp, a highlighted row) around them.
    const rect = region.rect
    const drawn =
      rect && rect.every((n) => Number.isFinite(n)) && rect[2] > rect[0] && rect[3] > rect[1]
        ? rect
        : undefined
    const row: Row = {
      id: this.nextId(fileId),
      fileId,
      kind: 'custom',
      pageIndex: region.pageIndex,
      start: region.start,
      end: region.end,
      value,
      rects: [],
      ...(drawn ? { rect: drawn } : {}),
      context: '',
      weak: false,
      occurrences: 1,
      picked: true,
      direct: true,
    }
    file.candidates.push(row)
    this.ids.set(row.id, { row, file })
    return { ok: true, id: row.id }
  }

  /** Add the markers a mask run registered, first registration order kept. */
  noteMapping(entries: readonly PiiMappingEntry[]): void {
    for (const entry of entries) {
      if (!this.mapping.has(entry.marker)) this.mapping.set(entry.marker, entry.value)
    }
  }

  mappingEntries(): PiiMappingEntry[] {
    return [...this.mapping].map(([marker, value]) => ({ marker, value }))
  }

  /** Put real values back from the table; tokens the table does not know are counted. */
  unmask(text: string): PiiUnmaskResult {
    if (this.mapping.size === 0) return { ok: false }
    let unknown = 0
    const out = text.replace(/\{\{[^{}]*\}\}/g, (token) => {
      const value = this.mapping.get(token)
      if (value === undefined) {
        unknown++
        return token
      }
      return value
    })
    return { ok: true, text: out, unknown }
  }

  /** [새 작업]: no files, no picks, no table, a fresh vault and default settings. */
  clear(): void {
    this.files = []
    this.ids.clear()
    this.counter = 0
    this.mapping.clear()
    this.groups.clear()
    this.groupSeq = 0
    this.currentVault = new PseudonymVault()
    this.classMarkers.clear()
    this.directMarkers.clear()
    this.settingsValue = defaultSettings()
  }

  private rowFor(row: Row): PdfPiiCandidateRow {
    // A row with no span is a rectangle over a picture: nothing to show or group by.
    const rectOnly = row.start < 0
    return {
      id: row.id,
      fileId: row.fileId,
      kind: row.kind,
      page: row.pageIndex + 1,
      shown: rectOnly ? '' : shownValue(row.kind, row.term ?? row.value),
      context: row.context,
      weak: row.weak,
      occurrences: row.occurrences,
      // A picture-only rectangle has no value to group by; its own id keeps it apart.
      group: rectOnly ? row.id : this.groupFor(row.kind, row.term ?? row.value),
      picked: row.picked,
      ...(row.givenName ? { givenName: true } : {}),
      ...(row.doubtful ? { doubtful: true } : {}),
      ...(rectOnly ? { rectOnly: true } : {}),
      ...(row.direct ? { direct: true } : {}),
    }
  }

  /** One opaque id per distinct value, the same in every file; never the value itself. */
  private groupFor(kind: PdfPiiKind, value: string): string {
    const key = `${kind}\u0000${value.trim()}`
    const known = this.groups.get(key)
    if (known) return known
    this.groupSeq++
    const group = `g${this.groupSeq}`
    this.groups.set(key, group)
    return group
  }

  private nextId(fileId: string): string {
    this.counter++
    return `pii:${this.id}:${fileId}:${this.counter}`
  }

  private forget(file: FileRecord): void {
    for (const row of file.candidates) this.ids.delete(row.id)
  }

  private fileById(fileId: string): FileRecord | undefined {
    return this.files.find((file) => file.fileId === fileId)
  }

  private fileForInput(inputId: string): FileRecord | undefined {
    return this.files.find((file) => file.inputId === inputId)
  }

  private filesFor(inputIds: readonly string[]): FileRecord[] {
    const out: FileRecord[] = []
    for (const inputId of inputIds) {
      const file = this.fileForInput(inputId)
      if (file) out.push(file)
    }
    return out
  }
}
