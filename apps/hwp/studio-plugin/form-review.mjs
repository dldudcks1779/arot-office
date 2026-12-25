import { cellKey, readFormContent, readFormTables } from './form-guard.mjs'

// Department, document and book names share their last two syllables with
// "signature". Still recognise unspaced signer labels such as "guardian signature".
const personal = /(?<![부문도])서명|날인|결재|자필|직접\s*(?:기입|작성|서명)|\(\s*인\s*\)/
const required = /필수(?!\s*(?:가\s*)?아(?:님|니|닙))/
const starDefinition = new RegExp(
  String.raw`[＊*]\s*(?:표시\s*)?(?:는|가)?\s*(?:${required.source}|반드시\s*(?:입력|기입|작성))`,
)
const choice = /[☐☑☒□■✓✔]/
const named =
  /성명|이름|전화|연락처|담당자|번호|주소|소속|기관|학년|생년월일|금액|일자|날짜|기간|장소|직위|부서|메일|신청인|신청자|신청일|작성자|직급|기한|일시|직장|상호|학번|학급|제목|사유|비고/
const keyOf = ({ table, row, col }) => [table, row, col].join('/')
const labelOf = (text) => Array.from(text.trim().replace(/\s+/g, ' ')).slice(0, 60).join('')
const target = (kind, props = {}) => ({
  kind,
  place: null,
  page: null,
  table: null,
  row: null,
  col: null,
  field: null,
  ...props,
})
const point = (cell) => ({
  table: cell.table.table,
  row: cell.row + 1,
  col: cell.col + 1,
  place: cell.place,
})

/** A complete layout read can take several bounded engine calls. Never mistake a
 * stalled cursor or an unreadable row for a clean page. */
function layoutOf(read) {
  const clips = []
  let measured = false
  let cursor = { table: 1, row: 1 }
  let reason = null
  try {
    while (cursor) {
      const part = read(cursor.table, cursor.row)
      if (part.measured > 0) measured = true
      if (part.readError) reason = 'readError'
      else if (part.partial) reason ??= 'limit'
      for (const { table, row, col, page } of part.cells) clips.push({ table, row, col, page })
      const next = part.next
      if (
        next &&
        !(next.table > cursor.table || (next.table === cursor.table && next.row > cursor.row))
      ) {
        reason ??= 'limit'
        break
      }
      cursor = next
    }
  } catch {
    reason = 'readError'
  }
  return { clips, reason, measured }
}

const shape = ({ rows, cols }) => ({ rows, cols })
function snapshot(inventory, layout, identity) {
  return {
    ...identity,
    pageCount: inventory.pageCount,
    tables: inventory.tables.map((table) => ({
      ...shape(table),
      table: table.table,
      key: cellKey({ sec: table.sec, para: table.para, path: table.path }),
      merges: (table.grid ?? [])
        .filter((c) => c.rowSpan > 1 || c.colSpan > 1)
        .map((c) => ({ row: c.row + 1, col: c.col + 1, rowSpan: c.rowSpan, colSpan: c.colSpan })),
    })),
    structureComplete: !inventory.reason,
    clips: layout.clips,
    layoutComplete: !layout.reason,
  }
}

export function formReviewBaseline(doc, helpers, identity) {
  return snapshot(readFormTables(doc, helpers), layoutOf(helpers.layout), identity)
}

function compare(before, after, inventory) {
  const changes = []
  const comparable = new Set()
  if (!before) return { changes, comparable, comparison: 'none', reason: 'noBaseline' }
  if (!before.structureComplete || !after.structureComplete)
    return { changes, comparable, comparison: 'partial', reason: 'limit' }
  const old = new Map(before.tables.map((t) => [t.key, t]))
  const current = new Map(after.tables.map((t) => [t.key, t]))
  const added = after.tables.filter((t) => !old.has(t.key))
  const removed = before.tables.filter((t) => !current.has(t.key))
  if (old.size !== current.size)
    changes.push({ kind: 'tableCount', target: null, before: old.size, after: current.size })
  // A path is an address, not an immutable table ID. After an insertion,
  // coordinates can now name the neighbouring table.
  const signature = (t) => JSON.stringify([t.rows, t.cols, t.merges])
  const shared = after.tables.filter((t) => old.has(t.key))
  const sharedShapes = new Set(shared.map(signature))
  const ambiguous =
    (old.size !== current.size && shared.some((t) => signature(old.get(t.key)) !== signature(t))) ||
    [...added, ...removed].some((t) => sharedShapes.has(signature(t))) ||
    (added.length && removed.length) ||
    (added.length && added[0].table <= old.size) ||
    (removed.length && removed[0].table <= current.size)
  if (ambiguous) return { changes, comparable, comparison: 'partial', reason: 'ambiguous' }
  const tableTarget = (t) => {
    const table = inventory.tables[t.table - 1]
    return target('cell', {
      table: t.table,
      row: 1,
      col: 1,
      place: { sec: table.sec, para: table.para, path: table.path, offset: 0, length: 0 },
    })
  }
  for (const t of after.tables) {
    const previous = old.get(t.key)
    const at = tableTarget(t)
    if (!previous) {
      changes.push({ kind: 'tableAdded', target: at, before: null, after: shape(t) })
      continue
    }
    const dimensions = previous.rows !== t.rows || previous.cols !== t.cols
    const merges = JSON.stringify(previous.merges) !== JSON.stringify(t.merges)
    if (dimensions)
      changes.push({ kind: 'dimensions', target: at, before: shape(previous), after: shape(t) })
    if (merges)
      changes.push({ kind: 'merges', target: at, before: previous.merges, after: t.merges })
    if (!dimensions && !merges && previous.table === t.table) comparable.add(t.table)
  }
  for (const t of removed)
    changes.push({
      kind: 'tableRemoved',
      target: target('cell', { table: t.table }),
      before: shape(t),
      after: null,
    })
  const complete =
    before.layoutComplete &&
    after.layoutComplete &&
    before.pageCount !== null &&
    after.pageCount !== null
  return {
    changes,
    comparable,
    comparison: complete ? 'complete' : 'partial',
    reason: complete ? null : 'readError',
  }
}

function byPosition(a, b) {
  const order = ({ target: t }) =>
    t.place
      ? [
          t.place.sec,
          t.place.para,
          ...(t.place.path ?? []).flatMap((s) => [s.controlIndex, s.cellIndex, s.cellParaIndex]),
          t.place.offset,
        ]
      : [Infinity]
  const left = order(a)
  const right = order(b)
  for (let i = 0; i < Math.min(left.length, right.length); i++)
    if (left[i] !== right[i]) return left[i] - right[i]
  return left.length - right.length
}

function reviewIssues(doc, helpers, content, after, before, comparable) {
  const found = new Map()
  const add = (key, at, group, reason, label, editable = false) => {
    let issue = found.get(key)
    if (!issue) {
      issue = {
        id: String(found.size + 1),
        target: at,
        group,
        reasons: [],
        label: labelOf(label),
        editable,
        clipOrigin: null,
      }
      found.set(key, issue)
    }
    if (!issue.reasons.includes(reason)) issue.reasons.push(reason)
    return issue
  }
  const { body, cells, fields, metadata, coverage } = content
  const legend = ({ text }) => starDefinition.test(text)
  const star = body.some(legend) || cells.some(legend)
  const isRequired = (text) => required.test(text) || (star && /[＊*]/.test(text))
  const cellIndex = new Map(cells.map((c) => [cellKey(c.place), c]))
  const fieldCells = new Map()
  for (const f of fields)
    if (f.place?.path) {
      const cell = cellIndex.get(cellKey(f.place))
      if (cell) {
        if (!fieldCells.has(cell)) fieldCells.set(cell, [])
        fieldCells.get(cell).push(f)
      }
    }
  const hasFieldErrors = coverage.find((c) => c.area === 'fields').status !== 'checked'
  const tablesCoverage = coverage.find((c) => c.area === 'tables')
  const isLabel = (text) => isRequired(text) || personal.test(text) || named.test(text)
  const byGrid = new Map(cells.map((c) => [keyOf(point(c)), c]))
  const left = new Map()
  const top = new Map()
  const contexts = new Map()
  for (const c of cells) {
    const prefix = c.table.table + '/'
    for (let k = 0; k < c.rowSpan; k++)
      left.set(prefix + (c.row + k) + '/' + (c.col + c.colSpan), c)
    if (c.row === 0) for (let k = 0; k < c.colSpan; k++) top.set(prefix + (c.col + k), c)
  }
  const labelOfCell = (c) =>
    !c ||
    !c.readable ||
    fieldCells.has(c) ||
    choice.test(c.text) ||
    c.text.length > 50 ||
    c.lines.some((l) => l.hits.length)
      ? ''
      : c.text
  // A first-column label alone belongs to its own row in a two-column form.
  const headers = new Set(
    cells
      .filter((c) => c.row === 0 && (c.col > 0 || c.colSpan > 1) && isLabel(labelOfCell(c)))
      .map((c) => c.table),
  )
  let bullets
  for (const cell of cells) {
    const { table, row, col, text } = cell
    const across = left.get(table.table + '/' + row + '/' + col)
    const above = row > 0 ? top.get(table.table + '/' + col) : null
    const side = labelOfCell(across)
    const head = labelOfCell(above)
    const heading = head && isLabel(head) && (headers.has(table) || table.cols === 1) ? head : ''
    const context = [side, heading].join(' ')
    const own = personal.test(context)
    const label = personal.test(heading) ? heading : side && isLabel(side) ? side : heading || side
    const held = fieldCells.get(cell) ?? []
    const id = 'c' + keyOf(point(cell))
    let firstRange
    for (const line of cell.lines)
      for (const hit of line.hits) {
        const at = target('cell', {
          ...point(cell),
          place: { ...line.place, offset: hit.offset, length: hit.length },
        })
        const range = JSON.stringify(at.place)
        firstRange ??= range
        add(
          range === firstRange ? id : id + ':' + range,
          at,
          own ? 'personal' : 'priority',
          hit.kind,
          label || hit.token,
        )
      }
    for (const f of held) {
      f.label = label
      f.context = context
    }
    if (!cell.readable || (!held.length && (!label || text))) continue
    try {
      if (!contexts.has(table)) {
        bullets ??= helpers.bulletChars(doc)
        contexts.set(table, helpers.coveredCells(doc, table))
      }
      const covered = contexts.get(table).has(cell.cell)
      const box = helpers.boxBulletsOf(doc, table, cell.cell, bullets).length > 0
      const props = JSON.parse(
        doc.getCellOwnPropertiesByPath(
          table.sec,
          table.para,
          JSON.stringify(table.path),
          cell.cell,
        ),
      )
      const locked = props.cellProtect || props.isHeader || box || covered
      const canEdit =
        !locked && after.layoutComplete && !hasFieldErrors && tablesCoverage.status === 'checked'
      if (held.length) {
        for (const f of held) {
          f.occupied = covered || (f.named && helpers.cellHoldsObject(doc, table, cell.cell))
          f.safe = canEdit && !f.occupied
        }
      } else if (
        !box &&
        !covered &&
        !props.isHeader &&
        !helpers.cellHoldsObject(doc, table, cell.cell)
      ) {
        const must = isRequired(context)
        const eligible =
          canEdit &&
          !own &&
          isLabel(label) &&
          !(side && heading && side !== heading && isLabel(side))
        add(
          id,
          target('cell', point(cell)),
          own ? 'personal' : must ? 'priority' : 'candidate',
          own ? 'personal' : must ? 'required' : 'possibleBlank',
          label,
          eligible,
        )
      }
    } catch {
      tablesCoverage.status = 'partial'
      tablesCoverage.reason = 'readError'
    }
  }
  for (const f of fields) {
    const cell = f.place?.path ? cellIndex.get(cellKey(f.place)) : null
    const at = target('field', { ...(cell ? point(cell) : {}), place: f.place, field: f.field })
    const ownName = f.name !== f.guide ? f.name : ''
    const label = personal.test(f.label) ? f.label : ownName || f.label || f.before || f.guide
    const context = [f.name, f.guide, f.context, f.before].join(' ')
    const own = personal.test(context)
    const editable =
      !!f.place &&
      !own &&
      !hasFieldErrors &&
      // An empty prefix is valid. A missing prefix means we could not read
      // the surrounding paragraph and may have missed a signature label.
      (f.place.path ? f.safe === true : f.before !== undefined && !choice.test(context))
    const id = 'f' + f.field
    if (f.empty && !f.occupied) {
      add(id, at, own ? 'personal' : 'priority', own ? 'personal' : 'emptyField', label, editable)
      if (!own && isRequired(context)) add(id, at, 'priority', 'required', label)
    }
    for (const hit of f.hits)
      add(id, at, own ? 'personal' : 'priority', hit.kind, label || hit.token)
  }
  const fieldLines = new Set(
    fields.flatMap((f) => (f.place && !f.place.path ? [f.place.sec + '/' + f.place.para] : [])),
  )
  for (const line of body) {
    const key = line.place.sec + '/' + line.place.para
    const label = line.text.trim()
    if (
      !fieldLines.has(key) &&
      !line.hits.length &&
      /[:：]$/.test(label) &&
      (personal.test(label) || isRequired(label))
    ) {
      const own = personal.test(label)
      add(
        'line' + key,
        target('text', { place: { ...line.place, offset: Array.from(label).length } }),
        own ? 'personal' : 'priority',
        own ? 'personal' : 'required',
        label,
      )
    }
    for (const hit of line.hits) {
      const place = { ...line.place, offset: hit.offset, length: hit.length }
      const prefix = Array.from(line.text)
        .slice(0, hit.offset)
        .join('')
        .split(/[/|,;\t]/)
        .at(-1)
        .trim()
      const own = personal.test(prefix)
      add(
        'b' + JSON.stringify(place),
        target('text', { place }),
        own ? 'personal' : 'priority',
        hit.kind,
        prefix || hit.token,
      )
    }
  }
  for (const p of metadata)
    for (const hit of p.hits) add('m' + p.field, target('metadata'), 'priority', hit.kind, p.field)
  const oldClips = new Set(before?.clips.map(keyOf))
  for (const clip of after.clips) {
    const key = keyOf(clip)
    const cell = byGrid.get(key)
    const held = fieldCells.get(cell)
    const field = held?.length === 1 ? found.get('f' + held[0].field) : null
    const at = cell
      ? target('cell', { ...point(cell), page: clip.page })
      : target('page', { page: clip.page })
    const id = field?.group === 'priority' ? 'f' + held[0].field : 'c' + key
    const issue = add(
      found.get(id)?.group === 'personal' ? 'clip' + key : id,
      at,
      'priority',
      'clipped',
      '',
    )
    issue.group = 'priority'
    issue.target.page = clip.page
    issue.clipOrigin =
      before?.layoutComplete && comparable.has(clip.table)
        ? oldClips.has(key)
          ? 'existing'
          : 'new'
        : 'unknown'
  }
  return [...found.values()].sort(byPosition)
}

export function reviewForm(doc, helpers, identity, options) {
  const inventory = readFormTables(doc, helpers)
  const layout = layoutOf(helpers.layout)
  const after = snapshot(inventory, layout, identity)
  const before = options.baseline?.documentId === identity.documentId ? options.baseline : null
  const { comparison, changes, comparable, reason } = compare(before, after, inventory)
  const content = readFormContent(doc, helpers, inventory, options)
  const issues = reviewIssues(doc, helpers, content, after, before, comparable)
  const coverage = content.coverage
  coverage.push({
    area: 'layout',
    status: layout.reason ? (layout.measured ? 'partial' : 'unavailable') : 'checked',
    reason: layout.reason,
  })
  coverage.push({
    area: 'structure',
    status:
      comparison === 'none' ? 'unavailable' : comparison === 'complete' ? 'checked' : 'partial',
    reason,
  })
  const current = coverage.filter((c) => c.area !== 'structure' && c.status !== 'excluded')
  const state = current.every((c) => c.status === 'unavailable')
    ? 'failed'
    : current.some((c) => c.status !== 'checked') || after.pageCount === null
      ? 'partial'
      : 'ready'
  return {
    ...identity,
    roundId: options.roundId,
    scanId: options.scanId,
    source: options.source,
    mixedEdits: options.mixedEdits === true,
    interrupted: options.interrupted === true,
    state,
    comparison,
    pages: { before: before?.pageCount ?? null, after: after.pageCount },
    issues,
    changes,
    coverage,
  }
}
