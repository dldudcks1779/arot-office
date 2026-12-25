import type { AgentToolCall } from '@genoffice/agent-core'
import type {
  AgentFormReview,
  AgentFormReviewBaseline,
  AgentFormReviewIdentity,
  AgentFormReviewOptions,
  AgentSegment,
} from '../../../studio-plugin/agent-plugin.mjs'
import type { AgentBridge } from '../ai/agent-bridge'

type Port = Pick<
  AgentBridge,
  | 'formReviewIdentity'
  | 'formReviewBaseline'
  | 'reviewForm'
  | 'readText'
  | 'formCellDigests'
  | 'listFields'
  | 'foreignChanges'
  | 'documentDigest'
>
interface Snapshot {
  review: AgentFormReview | null
  running: boolean
}
interface Round {
  documentId: string
  roundId: string
  baseline: AgentFormReviewBaseline | null
  interrupted: boolean
  mixedEdits: boolean
}

const role =
  /(?:성명|이름|소속|신청인|신청자|담당자|작성자|대표자|제출자|보호자|연락처|전화번호|생년월일|주소|일시|날짜|기간|장소|기관명|부서|직위|금액|사유|필수|예시)[\s:：/()（）*]*$/u
const marker = /[○◯〇]{2,}|□{2,}|\bOOO+\b|\bYYYY\b|\(\s*예시[^)]*\)|홍길동/gu
const hasValue = (s: string) => /[\p{L}\p{N}]/u.test(s.replace(marker, '').replace(role, ''))
const blankMark = /^\s*[○◯〇□]\s*$/u

/** A replacement can span the label as well as the value. Only the changed
 * portion can supply a value. A preserved placeholder next to a typo cannot. */
function answeredSlot(before: string, after: string, previous: string) {
  if (before === after) return false
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let a = before.length,
    b = after.length
  while (a > start && b > start && before[a - 1] === after[b - 1]) {
    a--
    b--
  }
  const put = after.slice(start, b)
  if (!hasValue(put)) return false
  if (blankMark.test(before)) return true
  if (!before.trim()) return role.test(previous.trim())
  if (role.test(before) && /[:：\s]$/u.test(before) && after.startsWith(before.trimEnd()))
    return true
  for (const hit of before.matchAll(marker)) {
    if (hit.index >= a || hit.index + hit[0].length <= start) continue
    if (hit[0] === '홍길동' && !role.test(before.slice(0, hit.index))) continue
    if (!put.includes(hit[0])) return true
  }
  return false
}

// Split on preserved text between slots, so a conjunction between two removed
// placeholders cannot be mistaken for a new answer (or hide one either side).
function answered(before: string, after: string, previous: string) {
  if (before === after) return false
  let left = 0,
    right = 0,
    last = -1
  for (const hit of before.matchAll(marker)) {
    if (last >= 0) {
      const middle = before.slice(last, hit.index)
      if (middle.trim()) {
        const at = after.indexOf(middle, right)
        if (at >= 0) {
          if (answeredSlot(before.slice(left, last), after.slice(right, at), previous)) return true
          left = last
          right = at
        }
      }
    }
    last = hit.index + hit[0].length
  }
  return answeredSlot(before.slice(left), after.slice(right), previous)
}

interface BodyAnswer {
  original: string
  previous: string
}

/** A paragraph edit replaces one consecutive slice. Carry the unchanged
 * suffix with it, and drop deleted slots instead of reading their neighbours
 * as answers. No copy of the document survives the tool call. */
function moveAnswers(answers: Map<number, BodyAnswer>, before: string[], after: string[]) {
  if (!answers.size || before.length === after.length) return
  let first = 0
  while (first < before.length && before[first] === after[first]) first++
  let end = before.length,
    next = after.length
  while (end > first && next > first && before[end - 1] === after[next - 1]) {
    end--
    next--
  }
  const shifted = new Map<number, BodyAnswer>()
  for (const [line, answer] of answers) {
    if (line < first) continue
    answers.delete(line)
    if (line >= end) shifted.set(line + next - end, answer)
  }
  for (const [line, answer] of shifted) answers.set(line, answer)
}

function rememberBody(
  answers: Map<number, BodyAnswer>,
  call: AgentToolCall,
  before: string,
  after: string,
  selection: AgentSegment[] | null,
) {
  const old = before.split(/\r?\n/)
  const next = after.split(/\r?\n/)
  moveAnswers(answers, old, next)
  if (call.name === 'delete_paragraph') return
  if (call.name === 'insert_paragraphs' && next.length !== old.length) return
  const { find, replace, paragraphs, first } = call.input
  if (typeof replace === 'string' && !hasValue(replace)) return
  const add = (i: number, original: string, value: string, previous: string) => {
    if (answered(original, value, previous) && !answers.has(i))
      answers.set(i, { original, previous })
  }
  if (call.name === 'replace_selection') {
    if (!selection || !Array.isArray(paragraphs)) return
    const start = typeof first === 'number' ? first - 1 : 0
    const selected = selection.slice(start, start + paragraphs.length)
    selected.forEach((s, index) => {
      const original = old[s.para]
      const prefix = original ? Array.from(original).slice(0, s.offset).join('') : ''
      if (typeof paragraphs[index] === 'string')
        add(s.para, prefix + s.text, prefix + paragraphs[index], old[s.para - 1] ?? '')
    })
    return
  }
  old.forEach((line, i) => {
    const current = next[i] ?? ''
    if (line === current) return
    if (typeof find === 'string' && typeof replace === 'string') {
      // A replace-all is a sequence of individual substitutions. Nothing
      // outside an actual match is new content.
      if (!find || !line.includes(find)) return
      if (call.name === 'replace_all' && line.replaceAll(find, () => replace) === current) {
        for (
          let start = line.indexOf(find);
          start !== -1;
          start = line.indexOf(find, start + find.length)
        ) {
          const single = line.slice(0, start) + replace + line.slice(start + find.length)
          if (answered(line, single, old[i - 1] ?? '')) {
            if (!answers.has(i)) answers.set(i, { original: line, previous: old[i - 1] ?? '' })
            return
          }
        }
        return
      }
    }
    add(i, line, current, old[i - 1] ?? '')
  })
}
type FormTarget =
  { field: number } | { table: number; cells: { row: number; col: number }[]; choices: boolean }
function formTarget({ name, input }: AgentToolCall): FormTarget | null {
  if (
    name === 'fill_field' &&
    typeof input.field === 'number' &&
    typeof input.value === 'string' &&
    input.value.trim()
  )
    return { field: input.field }
  const choices = name === 'check_boxes'
  if (
    (!choices && name !== 'fill_cells') ||
    !Array.isArray(input.cells) ||
    typeof input.table !== 'number'
  )
    return null
  const cells = input.cells
    .filter((c) => c && (choices || (typeof c.text === 'string' && c.text.trim())))
    .map(({ row, col }) => ({ row, col }))
  return cells.length ? { table: input.table, cells, choices } : null
}

const bodyTools = new Set(['replace_text', 'replace_all', 'replace_selection', 'insert_paragraphs'])
type FormValues = Map<string, string>
async function formValues(bridge: Port, target: FormTarget) {
  const values: FormValues = new Map()
  if ('field' in target) {
    const { field } = target
    const entry = (await bridge.listFields()).find((f) => f.field === field)
    if (entry) values.set('f' + field, entry.value)
  } else {
    const { table, cells } = target
    const digests = await bridge.formCellDigests(table, cells, target.choices)
    if (!digests || digests.length !== cells.length) return null
    for (const [index, cell] of cells.entries()) {
      const digest = digests[index]
      if (digest == null) return null
      values.set('t' + table + '/' + cell.row + '/' + cell.col, digest)
    }
  }
  return values.size ? values : null
}
async function optional<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return (await read()) ?? null
  } catch {
    return null
  }
}

let serial = 0
function token() {
  return String(++serial)
}

function empty(
  identity: AgentFormReviewIdentity,
  options: AgentFormReviewOptions,
  state: AgentFormReview['state'],
): AgentFormReview {
  return {
    documentId: identity.documentId,
    revision: identity.revision,
    scanId: options.scanId,
    source: options.source,
    interrupted: options.interrupted === true,
    mixedEdits: options.mixedEdits === true,
    roundId: options.roundId,
    state,
    comparison: 'none',
    pages: { before: null, after: null },
    issues: [],
    changes: [],
    coverage: [],
  }
}

export type FormReviewSession = ReturnType<typeof createFormReviewSession>
export type FormReviewRun = ReturnType<FormReviewSession['beginRun']>

/** Keep the live review with its tab. No text or answers are published to the
 * assistant's reply or to its persisted conversation. */
export function createFormReviewSession(bridge: Port) {
  const subscribers = new Set<() => void>()
  let snapshot: Snapshot = { review: null, running: false }
  let round: Round | null = null
  let scanSeq = 0
  let liveRun: string | null = null
  const identity = () => optional(() => bridge.formReviewIdentity())
  const foreign = () => optional(() => bridge.foreignChanges())
  function publish(review: AgentFormReview | null) {
    snapshot = { review, running: liveRun !== null }
    for (const listener of subscribers) listener()
  }
  function reset() {
    scanSeq++
    liveRun = null
    round = null
    publish(null)
  }
  function invalidate() {
    scanSeq++
    const current = snapshot.review
    if (current && current.state !== 'stale') publish(empty(current, current, 'stale'))
  }
  async function checkRevision() {
    const current = snapshot.review
    if (!current) return
    const now = await identity()
    if (current !== snapshot.review) return
    if (now && current.documentId !== now.documentId) reset()
    else if (!now || current.revision !== now.revision) invalidate()
  }
  async function scan(
    source: AgentFormReviewOptions['source'] = 'manual',
    repair?: AgentFormReviewIdentity,
  ) {
    if (liveRun) return
    const seq = ++scanSeq
    const scanId = token()
    const initial = await identity()
    if (seq !== scanSeq) return
    if (initial && repair) {
      if (initial.documentId !== repair.documentId) {
        reset()
        return
      }
      // A separate edit during delivery of the receipt requires a manual
      // recheck. Never adopt its revision as the result of our own repair.
      if (initial.revision !== repair.revision) {
        invalidate()
        return
      }
    }
    if (initial && round && initial.documentId !== round.documentId) {
      round = null
      if (source !== 'manual') {
        publish(null)
        return
      }
    }
    const options: AgentFormReviewOptions = {
      scanId,
      source,
      roundId: round?.roundId ?? null,
      baseline: round?.baseline ?? null,
      mixedEdits: round?.mixedEdits ?? false,
      interrupted: round?.interrupted ?? false,
    }
    if (!initial) {
      publish(
        empty(
          snapshot.review ?? { documentId: round?.documentId ?? token(), revision: 0 },
          options,
          'failed',
        ),
      )
      return
    }
    publish(empty(initial, options, 'checking'))
    const review = await optional(() => bridge.reviewForm(options))
    if (seq !== scanSeq) return
    const now = await identity()
    if (seq !== scanSeq) return
    if (now && now.documentId !== initial.documentId) {
      reset()
      return
    }
    if (!now || now.revision !== initial.revision) {
      publish(empty(initial, options, 'stale'))
    } else if (!review) {
      publish(empty(initial, options, 'failed'))
    } else if (
      review.scanId !== scanId ||
      review.roundId !== options.roundId ||
      review.documentId !== initial.documentId ||
      review.revision !== initial.revision
    ) {
      publish(empty(initial, options, 'stale'))
    } else {
      publish(review)
    }
  }

  function beginRun() {
    const id = token()
    liveRun = id
    publish(snapshot.review)
    const original = identity()
    const beforeForeign = foreign()
    let baseline: Promise<AgentFormReviewBaseline | null> | undefined
    const answers = new Map<number, BodyAnswer>()
    const values: FormValues = new Map()
    const recheck: FormTarget[] = []
    let unmeasured = false
    let digestStart: string | null | undefined
    let digestEnd: string | null = null
    const pending = new Set<Promise<void>>()
    let finishing: Promise<void> | undefined

    function beginEdit(call: AgentToolCall, selection: AgentSegment[] | null) {
      if (liveRun !== id || finishing) return null
      let complete!: () => void
      const done = new Promise<void>((resolve) => {
        complete = resolve
      })
      pending.add(done)
      baseline ??= optional(() => bridge.formReviewBaseline())
      // This read lives only for this call. The display summary may omit the
      // marker or stop before the affected occurrence of a replace-all.
      const before =
        bodyTools.has(call.name) || (answers.size > 0 && call.name === 'delete_paragraph')
          ? optional(() => bridge.readText())
          : null
      const target = formTarget(call)
      const slots = target ? optional(() => formValues(bridge, target)) : null
      return {
        baseline,
        before,
        slots,
        async mutated(from: string | null, to: string | null) {
          if (liveRun !== id) return
          invalidate()
          if (digestStart === undefined) digestStart = from
          digestEnd = to
          if (slots && target) {
            const saved = await slots
            if (!saved) unmeasured = true
            else {
              for (const [key, v] of saved) if (!values.has(key)) values.set(key, v)
              recheck.push(target)
            }
            return
          }
          if (!before) return
          const old = await before
          if (old === null) return
          const after = await optional(() => bridge.readText())
          if (after !== null) rememberBody(answers, call, old, after, selection)
        },
        close() {
          pending.delete(done)
          // A refused edit might leave a question open while the user types.
          // Only the first committed change pins the comparison.
          if (digestStart === undefined && pending.size === 0) baseline = undefined
          complete()
        },
      }
    }

    async function remaining() {
      if (unmeasured) return true
      if (answers.size) {
        const text = await optional(() => bridge.readText())
        if (text === null) return true
        const lines = text.split(/\r?\n/)
        for (const [i, slot] of answers)
          if (answered(slot.original, lines[i] ?? '', slot.previous)) return true
      }
      for (const target of recheck) {
        const now = await optional(() => formValues(bridge, target))
        if (!now) return true
        for (const [key, v] of now) if (v.trim() && values.get(key) !== v) return true
      }
      return false
    }
    async function end(interrupted: boolean) {
      await Promise.all(pending)
      if (liveRun !== id) return
      const start = await original
      const initial = await baseline
      baseline = undefined
      const from = start ?? initial
      const changed = await remaining()
      answers.clear()
      values.clear()
      recheck.length = 0
      const finalDigest =
        changed && interrupted && digestStart != null
          ? await optional(() => bridge.documentDigest())
          : digestEnd
      const first = await beforeForeign
      const last = changed ? await foreign() : null
      const now = await identity()
      if (liveRun !== id) return
      liveRun = null
      if (from && now && from.documentId !== now.documentId) {
        reset()
        return
      }
      if (now && snapshot.review && snapshot.review.documentId !== now.documentId) reset()
      else publish(snapshot.review)
      if (!changed || (digestStart != null && digestStart === finalDigest)) return
      round = {
        roundId: id,
        documentId: now?.documentId ?? from?.documentId ?? token(),
        baseline: initial && (!now || initial.documentId === now.documentId) ? initial : null,
        interrupted,
        mixedEdits: first !== null && last !== null && first !== last,
      }
      await scan('auto')
    }
    return {
      id,
      beginEdit,
      finish(interrupted = false) {
        return (finishing ??= end(interrupted))
      },
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      subscribers.add(listener)
      return () => {
        subscribers.delete(listener)
      }
    },
    reset,
    invalidate,
    checkRevision,
    scan,
    beginRun,
  }
}
