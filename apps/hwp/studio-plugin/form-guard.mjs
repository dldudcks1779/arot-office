/**
 * Text and position reads shared by the existing AI guard and the local review.
 * Only the former returns snippets. The latter can also see empty answer slots.
 */
const PLACEHOLDERS = [
  ['○○', /[○◯〇]{2,}/gu],
  ['□□', /□{2,}/gu],
  ['OOO', /\bO{3,}\b/gu],
  ['(예시)', /\(\s*예시[^)]*\)/gu],
  ['YYYY', /\bYYYY\b/gu],
  ['홍길동', /홍길동/gu],
]

function markers(text, words, placeholders) {
  const hits = []
  const hasSurrogates = /[\u{10000}-\u{10FFFF}]/u.test(text)
  const add = (kind, token, index, match) => {
    hits.push({
      kind,
      token,
      offset: hasSurrogates ? Array.from(text.slice(0, index)).length : index,
      length: Array.from(match).length,
    })
  }
  if (placeholders) {
    for (const [token, pattern] of PLACEHOLDERS) {
      for (const match of text.matchAll(pattern)) add('placeholder', token, match.index, match[0])
    }
  }
  for (const word of words) {
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length))
      add('forbidden', word, at, word)
  }
  return hits.sort((a, b) => a.offset - b.offset)
}

export function readFormTables(doc, helpers) {
  let pageCount = null
  let tables = []
  let reason = null
  try {
    pageCount = doc.pageCount() || null
  } catch {
    /* Pages and table structure are independent. */
  }
  try {
    const found = helpers.tablesOf(doc)
    if (found.partial) reason = 'limit'
    tables = found.tables.map((table, index) => {
      let grid = null
      try {
        grid = helpers.gridOf(doc, table)
      } catch {
        reason = 'readError'
      }
      return { ...table, table: index + 1, grid }
    })
  } catch {
    reason = 'readError'
  }
  return { pageCount, tables, reason }
}

function fingerprint({ pageCount, tables }) {
  if (pageCount === null) throw new Error('Cannot read form page count')
  return {
    pageCount,
    tableCount: tables.length,
    tables: tables.map(({ table, rows, cols, grid }) => ({
      table,
      rows,
      cols,
      spanSig: grid?.map((c) => `${c.row},${c.col},${c.rowSpan}x${c.colSpan}`).join(';') ?? '',
    })),
  }
}

export function snapshotFormStructure(doc, tablesOf, gridOf) {
  return fingerprint(readFormTables(doc, { tablesOf, gridOf }))
}

export const locationKey = ({ sec, para, path }) => JSON.stringify([sec, para, path ?? []])
export const cellKey = ({ sec, para, path }) =>
  locationKey({
    sec,
    para,
    path: path?.map((step, i) => (i === path.length - 1 ? { ...step, cellParaIndex: 0 } : step)),
  })

/** A real answer may be identical to the guide. Only a zero-length slot with
 * no stored value can be offered for local repair. */
export const emptyReviewField = (field) =>
  field.value === '' &&
  Number.isInteger(field.startCharIdx) &&
  field.startCharIdx >= 0 &&
  field.startCharIdx === field.endCharIdx

export function readFormContent(doc, helpers, inventory, options) {
  const words = Array.isArray(options.forbidWords)
    ? [...new Set(options.forbidWords.filter((w) => typeof w === 'string' && w.trim()))]
    : []
  const scan = (text) => markers(text, words, options.checkPlaceholders !== false)
  const body = []
  const cells = []
  const fields = []
  const metadata = []
  const coverage = []
  const record = (area, status = 'checked', reason = null) =>
    coverage.push({ area, status, reason })
  const fieldsAt = new Map()
  try {
    const all = formFieldsOf(doc)
    for (const [index, field] of all.entries()) {
      const place = fieldPlace(field)
      const text = String(field.value ?? '')
      const empty = emptyReviewField(field)
      const item = {
        field: index + 1,
        place,
        text,
        empty,
        name: field.name ?? '',
        guide: field.guide ?? '',
        named: field.cellField === true,
        hits: empty ? [] : scan(text),
      }
      fields.push(item)
      if (place) {
        const key = locationKey(place)
        if (!fieldsAt.has(key)) fieldsAt.set(key, [])
        fieldsAt.get(key).push(item)
      }
    }
    record('fields')
  } catch {
    record('fields', fields.length ? 'partial' : 'unavailable', 'readError')
  }

  // Values also appear in the surrounding paragraph. Attribute each hit to
  // its own field, even when two fields have the same name, value or engine ID.
  const paragraph = (place, text) => {
    const held = fieldsAt.get(locationKey(place)) ?? []
    if (held.length) {
      const chars = Array.from(text)
      let from = 0
      for (const f of held.sort((a, b) => a.place.offset - b.place.offset)) {
        f.before = chars
          .slice(from, f.place.offset)
          .join('')
          .replace(/^[\s/|,;:]+/, '')
          .trim()
        from = f.place.offset + (f.empty ? 0 : Array.from(f.text).length)
      }
    }
    const hits = scan(text).filter(
      (hit) =>
        !held.some((f) =>
          f.hits.some(
            (other) => other.token === hit.token && f.place.offset + other.offset === hit.offset,
          ),
        ),
    )
    return { place, text, hits }
  }
  let bodyError = false
  try {
    const sections = doc.getSectionCount()
    for (let sec = 0; sec < sections; sec++) {
      const count = doc.getParagraphCount(sec)
      for (let para = 0; para < count; para++) {
        try {
          const len = doc.getParagraphLength(sec, para)
          body.push(
            paragraph(
              { sec, para, offset: 0, length: 0 },
              len ? doc.getTextRange(sec, para, 0, len) : '',
            ),
          )
        } catch {
          bodyError = true
        }
      }
    }
  } catch {
    bodyError = true
  }
  if (bodyError) record('body', body.length ? 'partial' : 'unavailable', 'readError')
  else record('body')

  let error = inventory.reason
  for (const table of inventory.tables) {
    for (const entry of table.grid ?? []) {
      const lines = []
      const place = {
        sec: table.sec,
        para: table.para,
        path: helpers.cellAt(table.path, entry.cell, 0),
        offset: 0,
        length: 0,
      }
      let readable = true
      try {
        const count = doc.getCellParagraphCountByPath(
          table.sec,
          table.para,
          JSON.stringify(place.path),
        )
        if (!(count > 0)) throw new Error('missing cell paragraph')
        for (let k = 0; k < count; k++) {
          const path = helpers.cellAt(table.path, entry.cell, k)
          const json = JSON.stringify(path)
          const len = doc.getCellParagraphLengthByPath(table.sec, table.para, json)
          lines.push(
            paragraph(
              { ...place, path },
              len ? doc.getTextInCellByPath(table.sec, table.para, json, 0, len) : '',
            ),
          )
        }
      } catch {
        readable = false
        error = 'readError'
      }
      cells.push({
        ...entry,
        table,
        place,
        lines,
        readable,
        text: lines
          .map((p) => p.text)
          .join('\n')
          .trim(),
      })
    }
  }
  if (error) record('tables', cells.length ? 'partial' : 'unavailable', error)
  else record('tables')

  try {
    const summary = doc.getDocumentInfo ? JSON.parse(doc.getDocumentInfo())?.summary : null
    if (!summary || typeof summary !== 'object' || !Object.keys(summary).length)
      record('metadata', 'excluded', 'unsupported')
    else {
      for (const [field, text] of Object.entries(summary)) {
        if (typeof text === 'string' && text.trim())
          metadata.push({ field, text, hits: scan(text) })
      }
      record('metadata')
    }
  } catch {
    record('metadata', 'unavailable', 'readError')
  }
  return { body, cells, fields, metadata, coverage }
}

export function checkFormGuard(doc, helpers, options = {}) {
  const inventory = readFormTables(doc, helpers)
  const current = fingerprint(inventory)
  const { baseline } = options
  const structureDiffs = []
  if (baseline) {
    if (baseline.tableCount !== current.tableCount)
      structureDiffs.push({
        kind: 'table_count_changed',
        before: baseline.tableCount,
        after: current.tableCount,
      })
    for (let i = 0; i < Math.min(baseline.tables.length, current.tables.length); i++) {
      const b = baseline.tables[i]
      const c = current.tables[i]
      if (b.rows !== c.rows || b.cols !== c.cols)
        structureDiffs.push({
          kind: 'table_dimensions_changed',
          table: i + 1,
          before: `${b.rows}x${b.cols}`,
          after: `${c.rows}x${c.cols}`,
        })
      else if (b.spanSig !== c.spanSig)
        structureDiffs.push({ kind: 'table_merges_changed', table: i + 1 })
    }
  }
  const pageDelta = baseline ? current.pageCount - baseline.pageCount : 0
  const { body, cells, fields, metadata, coverage } = readFormContent(
    doc,
    helpers,
    inventory,
    options,
  )
  const residues = []
  const report = (line, origin) => {
    for (const { kind, token } of line.hits) {
      if (residues.length >= 100) {
        const area = coverage.find(
          (c) =>
            c.area ===
            { body: 'body', cell: 'tables', field: 'fields', metadata: 'metadata' }[origin.where],
        )
        area.status = 'partial'
        area.reason = 'limit'
        return
      }
      residues.push({
        ...origin,
        kind,
        token,
        snippet: line.text.replace(/\s+/g, ' ').trim().slice(0, 60),
      })
    }
  }
  for (const line of body)
    report(line, { where: 'body', sec: line.place.sec, para: line.place.para })
  for (const cell of cells)
    for (const line of cell.lines)
      report(line, {
        where: 'cell',
        table: cell.table.table,
        row: cell.row + 1,
        col: cell.col + 1,
        sec: cell.place.sec,
        para: cell.place.para,
      })
  for (const field of fields)
    report(field, { where: 'field', field: field.field, name: field.name })
  for (const prop of metadata) report(prop, { where: 'metadata', field: prop.field })
  return {
    ok:
      structureDiffs.length === 0 &&
      pageDelta <= 0 &&
      residues.length === 0 &&
      coverage.every((c) => c.status === 'checked' || c.status === 'excluded'),
    pageCount: current.pageCount,
    ...(baseline ? { pageDelta } : {}),
    structureOk: structureDiffs.length === 0,
    structureDiffs,
    residueCount: residues.length,
    residues,
    coverage,
  }
}

/** Where a form field is; null for a field in a text box or a note, which has no such address. */
export function fieldPlace(field) {
  const where = field.location
  if (!where) return null
  const path = Array.isArray(where.path) ? where.path : []
  if (path.some((entry) => entry.type !== 'cell')) return null
  return {
    sec: where.sectionIndex,
    para: where.paraIndex,
    ...(path.length > 0
      ? {
          path: path.map((entry) => ({
            controlIndex: entry.controlIndex,
            cellIndex: entry.cellIndex,
            cellParaIndex: entry.paraIndex,
          })),
        }
      : {}),
    offset: field.startCharIdx ?? 0,
    length: 0,
  }
}

/**
 * The fields a form asks to be filled in: click-here fields and named table cells, in
 * document order. The engine lists every field, also a formula (a table's =SUM total) and
 * a hyperlink, which are not answers: filling one would overwrite the computed value or
 * the link text. listFields numbers these, and fillField and readTable use the numbers.
 */
export function formFieldsOf(doc) {
  // a memo is neither: it never takes an answer and never shifts the numbers
  return JSON.parse(doc.getFieldList()).filter(
    (field) =>
      field.fieldType !== 'memo' && (field.cellField === true || field.fieldType === 'clickhere'),
  )
}
