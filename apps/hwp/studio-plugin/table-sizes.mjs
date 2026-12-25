/**
 * Row and column sizes for the table keys of hancom-keys.mjs, in a table that may hold merged
 * cells. The engine stores a size per cell (`resizeTableCells` changes each cell's own width or
 * height), so a change is planned per grid column or row and every cell takes the sum over the
 * columns/rows it spans. A merged cell across a moved boundary then takes +step and -step, and
 * stays as it is, which is what Hancom Hangul 2024 writes for the same keys (2026-10-31).
 *
 * Heights: a table the editor made stores rows far lower than its text draws them (282 HWPUNIT
 * against about 1,270), and a row draws at the larger of the two. Hangul grows a row by its step
 * from the height it draws at, so a row grows on the first press; the plans here start from the
 * drawn height too. Widths draw as stored.
 *
 * Pure functions; hancom-keys.mjs reads the cells and writes the updates.
 */

/** The engine's least cell width or height (HWPUNIT); it raises anything below it. */
export const MIN_CELL_SIZE = 200

/**
 * What Hangul keeps of a cell's width between its left and right margins (HWPUNIT, 1 mm): its
 * size keys stop a column there, whatever the margins (Hancom Hangul 2024, 2026-12-19: margins of
 * 0, 500, 1020 and 1900 stop at 283, 783, 1303 and 2183). Rows need no such number: a row draws
 * no lower than its text.
 */
export const LEAST_CELL_ROOM = 283

/** The least width of a cell with these left and right margins. */
export const leastCellWidth = (left, right) =>
  Math.max(MIN_CELL_SIZE, Math.max(0, left) + Math.max(0, right) + LEAST_CELL_ROOM)

/** The least size a cell may shrink to; `leastWidth` is on the cells read from a document. */
const leastOf = (cell, axis) =>
  axis === 'col' ? Math.max(MIN_CELL_SIZE, cell.leastWidth ?? 0) : MIN_CELL_SIZE

/** HWPUNIT per CSS pixel at 100%, the unit of the engine's cell boxes. */
export const HWPUNIT_PER_PX = 7200 / 96

const spanOf = (cell, axis) => (axis === 'col' ? cell.colSpan : cell.rowSpan)
const startOf = (cell, axis) => (axis === 'col' ? cell.col : cell.row)

/**
 * The table's grid from its cells ({ cellIdx, row, col, rowSpan, colSpan, width, height, and
 * drawnHeight in HWPUNIT when known }): each column's width and each row's stored and drawn height,
 * read from the cells that span that one column/row alone, with missing staggered column widths
 * derived from the solved column lines when every line can be told.
 */
export function gridOf(cells) {
  const colCount = Math.max(0, ...cells.map((c) => c.col + c.colSpan))
  const rowCount = Math.max(0, ...cells.map((c) => c.row + c.rowSpan))
  const colWidth = Array(colCount).fill(undefined)
  const rowStored = Array(rowCount).fill(undefined)
  const rowDrawn = Array(rowCount).fill(undefined)
  for (const cell of cells) {
    if (cell.colSpan === 1) colWidth[cell.col] = Math.max(colWidth[cell.col] ?? 0, cell.width)
    if (cell.rowSpan === 1) {
      rowStored[cell.row] = Math.max(rowStored[cell.row] ?? 0, cell.height)
      if (Number.isFinite(cell.drawnHeight)) {
        rowDrawn[cell.row] = Math.max(rowDrawn[cell.row] ?? 0, cell.drawnHeight)
      }
    }
  }
  if (colWidth.some((w) => w === undefined)) {
    const lines = axisLines(cells, 'col')
    if (lines) {
      for (let c = 0; c < colCount; c += 1) {
        if (colWidth[c] === undefined && lines[c + 1] > lines[c]) {
          colWidth[c] = lines[c + 1] - lines[c]
        }
      }
    }
  }
  return { colCount, rowCount, colWidth, rowStored, rowDrawn }
}

/** A row's height as it draws: the stored height, or the text's when that is taller. */
export function rowBase(grid, row) {
  const stored = grid.rowStored[row]
  if (stored === undefined) return undefined
  return Math.max(stored, grid.rowDrawn[row] ?? 0)
}

/**
 * The change that brings row `row` to draw at `target`. A row is never stored taller to make it
 * draw lower: its text holds it up, and only the stored minimum can go.
 */
function rowDelta(grid, row, target, growing) {
  const change = Math.max(MIN_CELL_SIZE, target) - grid.rowStored[row]
  return growing ? change : Math.min(0, change)
}

/**
 * The cell updates for per-column (axis 'col') or per-row ('row') changes: `deltas[i]` is the
 * change of column/row i (undefined or 0 leaves it). Each cell takes the sum over what it spans.
 */
export function spanUpdates(cells, axis, deltas) {
  const updates = []
  for (const cell of cells) {
    let change = 0
    for (let i = startOf(cell, axis); i < startOf(cell, axis) + spanOf(cell, axis); i += 1) {
      change += deltas[i] ?? 0
    }
    if (change === 0) continue
    updates.push(
      axis === 'col'
        ? { cellIdx: cell.cellIdx, widthDelta: change }
        : { cellIdx: cell.cellIdx, heightDelta: change },
    )
  }
  return updates
}

/**
 * The deltas made safe: no cell shrinks below its least size (a cell already below it stays as it
 * is; one the engine would raise to MIN_CELL_SIZE breaks the sums of the cells beside it), and a staggered grid column without a 1-span cell must not shrink to zero
 * (resizeTableCells keeps column order), so the whole change is scaled back until every cell and
 * virtual column stays valid. Null when nothing can move.
 */
function withinLimits(cells, axis, deltas, grid = null) {
  let scale = 1
  for (const cell of cells) {
    let change = 0
    for (let i = startOf(cell, axis); i < startOf(cell, axis) + spanOf(cell, axis); i += 1) {
      change += deltas[i] ?? 0
    }
    if (change >= 0) continue
    const size = axis === 'col' ? cell.width : cell.height
    const room = Math.max(0, size - leastOf(cell, axis))
    scale = Math.min(scale, room / -change)
  }
  if (axis === 'col' && grid) {
    for (let c = 0; c < grid.colCount; c += 1) {
      const change = deltas[c] ?? 0
      if (change >= 0) continue
      const hasUnitCell = cells.some((cell) => cell.col === c && cell.colSpan === 1)
      if (hasUnitCell) continue
      const room = Math.max(0, (grid.colWidth[c] ?? 0) - 1)
      scale = Math.min(scale, room / -change)
    }
  }
  if (scale <= 0) return null
  if (scale >= 1) return deltas
  return deltas.map((d) => (d === undefined ? d : Math.trunc(d * scale)))
}

/**
 * The updates for safe deltas. A row plan also names the heights its growing rows should draw at
 * (`rowTargets`, row → HWPUNIT, not enumerable): the engine shares a merged cell's text over the
 * rows it spans by its own rule, so hancom-keys.mjs looks once more after drawing and makes up a
 * row that came out short. Not when the plan had to be scaled back to keep the least sizes.
 */
const finish = (cells, axis, deltas, targets, grid = null) => {
  const safe = withinLimits(cells, axis, deltas, grid)
  if (!safe) return []
  const updates = spanUpdates(cells, axis, safe)
  if (targets?.size && safe === deltas) {
    Object.defineProperty(updates, 'rowTargets', { value: targets, enumerable: false })
  }
  return updates
}

/**
 * Hangul's Ctrl+arrow on a block over columns/rows first..last: each grows (step > 0) or shrinks
 * by the step and the table with them.
 */
export function resizeLines(cells, axis, first, last, step) {
  const grid = gridOf(cells)
  const deltas = []
  const targets = new Map()
  for (let i = first; i <= last; i += 1) {
    if (axis === 'col') {
      if (grid.colWidth[i] !== undefined) deltas[i] = step
    } else {
      const base = rowBase(grid, i)
      if (base === undefined) continue
      deltas[i] = rowDelta(grid, i, base + step, step > 0)
      if (step > 0) targets.set(i, base + step)
    }
  }
  return finish(cells, axis, deltas, axis === 'row' ? targets : undefined, grid)
}

/**
 * Hangul's Alt+arrow on a block whose last column/row is `last`: the boundary after it moves by
 * the step, `last` taking the change and the column/row after it the opposite, so the table keeps
 * its size. A merged cell across the boundary stays as it is. Nothing at the table's edge.
 */
export function moveBoundary(cells, axis, last, step) {
  const grid = gridOf(cells)
  const next = last + 1
  const count = axis === 'col' ? grid.colCount : grid.rowCount
  if (next >= count) return []
  const deltas = []
  if (axis === 'col') {
    if (grid.colWidth[last] === undefined || grid.colWidth[next] === undefined) return []
    deltas[last] = step
    deltas[next] = -step
  } else {
    const before = rowBase(grid, last)
    const after = rowBase(grid, next)
    if (before === undefined || after === undefined) return []
    const moved = Math.min(
      Math.abs(step),
      step > 0 ? after - MIN_CELL_SIZE : before - MIN_CELL_SIZE,
    )
    if (moved <= 0) return []
    const signed = step > 0 ? moved : -moved
    deltas[last] = rowDelta(grid, last, before + signed, signed > 0)
    deltas[next] = rowDelta(grid, next, after - signed, signed < 0)
    const growing = signed > 0 ? [last, before + signed] : [next, after - signed]
    return finish(cells, axis, deltas, new Map([growing]), grid)
  }
  return finish(cells, axis, deltas, undefined, grid)
}

/** Shift+arrow on a selected table: every column (or row) grows or shrinks by the step. */
export function resizeAll(cells, axis, step) {
  const grid = gridOf(cells)
  return resizeLines(cells, axis, 0, (axis === 'col' ? grid.colCount : grid.rowCount) - 1, step)
}

/** Solved grid line coordinates along an axis (HWPUNIT from the table's edge), or null. */
function axisLines(cells, axis) {
  const start = (c) => (axis === 'col' ? c.col : c.row)
  const span = (c) => (axis === 'col' ? c.colSpan : c.rowSpan)
  const size = (c) => (axis === 'col' ? c.width : (c.drawnHeight ?? c.height))
  const count = Math.max(0, ...cells.map((c) => start(c) + span(c)))
  const lines = Array(count + 1).fill(undefined)
  lines[0] = 0
  const ordered = [...cells].sort((a, b) => span(a) - span(b) || start(a) - start(b))
  for (let grown = true; grown;) {
    grown = false
    for (const cell of ordered) {
      const s = start(cell)
      const e = s + span(cell)
      if (lines[s] !== undefined && lines[e] === undefined) {
        lines[e] = lines[s] + size(cell)
        grown = true
      } else if (lines[s] === undefined && lines[e] !== undefined) {
        lines[s] = lines[e] - size(cell)
        grown = true
      }
    }
  }
  if (lines.some((line) => line === undefined)) return null
  return lines
}

/**
 * Each cell's start and end along an axis (HWPUNIT from the table's edge), from the cells' sizes:
 * every grid line is the end of a cell that starts on the line before it. For heights the size is
 * the drawn height (`drawnHeight`, falling back to the stored one). Null when a line cannot be told.
 */
export function cellExtents(cells, axis) {
  const lines = axisLines(cells, axis)
  if (!lines) return null
  return cells.map((c) => [lines[startOf(c, axis)], lines[startOf(c, axis) + spanOf(c, axis)]])
}

/**
 * Hangul's W and H (셀 너비를 같게, 셀 높이를 같게) over the whole table, as Hancom Hangul 2024
 * writes them (2026-10-31): W makes the cells that lie in each row equally wide across the row,
 * H the cells that lie in each column equally tall down the column, from the heights they draw at
 * (so H gives every row the average height, not the tallest). Where rows hold different numbers
 * of cells the boundaries no longer line up and the grid splits, as in Hangul (a 3×3 table whose
 * top row merges A and B gets four columns). A cell spanning several rows (for W) takes its place
 * from the first of them; the cells of a later row share what is left around it.
 *
 * Hangul never leaves a cell shorter than its text: with four lines in one cell H gives every row
 * the height of those four lines. `least` is that: the table's size at the least, for a caller
 * that has seen a cell draw taller than its share.
 *
 * With `range` (a block's { startRow, startCol, endRow, endCol }, grown over the merged cells it
 * cuts, coveringRange) only the cells inside it are sized, as Hangul's help has it ("셀 블록으로
 * 설정한 셀들의 너비가 같아집니다"): the same rule within the block, which keeps its outer edges,
 * and every other cell stays where it is, so the grid splits where the block's lines move.
 *
 * The cells' new starts and ends ([{ cellIdx, start, end }]) for the engine's setTableCellExtents,
 * [] when nothing changes, null when the cells cannot be placed. With `range` only the block's
 * cells are in it: the engine keeps the others at the sizes they store.
 */
export function equalExtents(cells, axis, least = 0, range = null) {
  const extents = cellExtents(cells, axis)
  if (!extents) return null
  const cross = axis === 'col' ? 'row' : 'col'
  const crossStart = (c) => c[cross]
  const crossSpan = (c) => (cross === 'row' ? c.rowSpan : c.colSpan)
  const inside = (c) =>
    !range ||
    (c.row >= range.startRow &&
      c.row + c.rowSpan - 1 <= range.endRow &&
      c.col >= range.startCol &&
      c.col + c.colSpan - 1 <= range.endCol)
  const sized = cells.map((cell, i) => i).filter((i) => inside(cells[i]))
  if (sized.length === 0) return []
  const firstLine = range ? (cross === 'row' ? range.startRow : range.startCol) : 0
  const lineEnd = range
    ? (cross === 'row' ? range.endRow : range.endCol) + 1
    : Math.max(0, ...cells.map((c) => crossStart(c) + crossSpan(c)))
  const origin = Math.min(...sized.map((i) => extents[i][0]))
  const total = Math.max(origin + least, ...sized.map((i) => extents[i][1]))
  const placed = new Map()
  for (let line = firstLine; line < lineEnd; line += 1) {
    const members = cells
      .map((cell, i) => ({ cell, i, start: extents[i][0] }))
      .filter(
        ({ cell }) =>
          inside(cell) && line >= crossStart(cell) && line < crossStart(cell) + crossSpan(cell),
      )
      .sort((a, b) => a.start - b.start)
    // runs of cells not yet placed, each sharing the room between the placed cells around it
    let from = origin
    let run = []
    const share = (to) => {
      const room = to - from
      run.forEach(({ i }, k) => {
        const start = from + Math.round((room * k) / run.length)
        const end = from + Math.round((room * (k + 1)) / run.length)
        placed.set(i, [start, end])
      })
      run = []
    }
    for (const member of members) {
      const fixed = placed.get(member.i)
      if (!fixed) {
        run.push(member)
        continue
      }
      share(fixed[0])
      from = fixed[1]
    }
    share(total)
  }
  // sharing rounds each run on its own, so one boundary can come out a unit apart in two lines;
  // boundaries closer than half a pixel are the same line. Only the sized cells are looked at
  // and handed back: a cell outside a block keeps what it stores, even where its edge lies a
  // little off the block's lines
  const raw = sized.map((i) => placed.get(i) ?? extents[i])
  const snapped = new Map()
  let line
  for (const value of [...new Set(raw.flat())].sort((a, b) => a - b)) {
    if (line === undefined || value - line >= HWPUNIT_PER_PX / 2) line = value
    snapped.set(value, line)
  }
  const next = raw.map(([start, end]) => [snapped.get(start), snapped.get(end)])
  const moved = next.some(
    ([start, end], k) =>
      Math.abs(start - extents[sized[k]][0]) >= HWPUNIT_PER_PX / 2 ||
      Math.abs(end - extents[sized[k]][1]) >= HWPUNIT_PER_PX / 2,
  )
  if (!moved) return []
  return sized.map((i, k) => ({ cellIdx: cells[i].cellIdx, start: next[k][0], end: next[k][1] }))
}

/**
 * After H, the table height at which every cell's equal share holds its text: a cell that draws
 * taller than it stores is held up by its text, and its column shares the table among as many
 * cells as lie in it. 0 when every cell draws at the size it stores.
 */
export function textLeast(cells) {
  let least = 0
  for (const cell of cells) {
    if (cell.drawnHeight === undefined || cell.drawnHeight - cell.height < HWPUNIT_PER_PX / 2) {
      continue
    }
    const sharing = cells.filter(
      (other) => other.col <= cell.col && cell.col < other.col + other.colSpan,
    ).length
    least = Math.max(least, cell.drawnHeight * sharing)
  }
  return least
}

const cellContaining = (cells, point) => {
  if (!point) return -1
  return cells.findIndex(
    (c) =>
      point.row >= c.row &&
      point.row < c.row + c.rowSpan &&
      point.col >= c.col &&
      point.col < c.col + c.colSpan,
  )
}

/**
 * Hangul's Shift+arrow on a cell block (single cell or multi-cell), measured on Hancom Hangul
 * 2024: the moving boundary is the right (axis 'col') or bottom (axis 'row') edge of the block's
 * focus cell (falling back to the block's end cell). Every cell in the block whose edge lies on
 * that boundary moves by `step`, and every adjacent neighbour on the far side of that boundary
 * moves oppositely, keeping the table's outer size fixed while splitting or re-aligning the grid.
 *
 * Returns every cell's start and end ([{ cellIdx, start, end }]) for setTableCellExtents, or null
 * where Hangul refuses: the table's outer edge (nothing beyond to give way), a neighbour reaching
 * past the moving cells' cross-axis span, or a moved cell with no room left to shrink. A column
 * edge stops where a shrinking cell reaches its least width; a row lower than its least is refused.
 */
export function moveBlockEdge(cells, axis, range, step, focus = null) {
  const extents = cellExtents(cells, axis)
  if (!extents || !range) return null
  let focusIdx = cellContaining(cells, focus)
  if (focusIdx < 0) focusIdx = cellContaining(cells, { row: range.endRow, col: range.endCol })
  if (focusIdx < 0) focusIdx = cellContaining(cells, { row: range.startRow, col: range.startCol })
  if (focusIdx < 0) return null

  const edge = extents[focusIdx][1]
  const block = coveringRange(cells, range)
  const crossStart = (c) => (axis === 'col' ? c.row : c.col)
  const crossEnd = (c) => crossStart(c) + (axis === 'col' ? c.rowSpan : c.colSpan)
  const inside = (c) =>
    c.row >= block.startRow &&
    c.row + c.rowSpan - 1 <= block.endRow &&
    c.col >= block.startCol &&
    c.col + c.colSpan - 1 <= block.endCol

  const before = []
  const coveredByBefore = new Set()
  for (let i = 0; i < cells.length; i += 1) {
    if (!inside(cells[i])) continue
    if (Math.abs(extents[i][1] - edge) >= HWPUNIT_PER_PX / 2) continue
    before.push(i)
    for (let k = crossStart(cells[i]); k < crossEnd(cells[i]); k += 1) coveredByBefore.add(k)
  }
  if (before.length === 0) return null

  const after = []
  const coveredByAfter = new Set()
  for (let j = 0; j < cells.length; j += 1) {
    if (Math.abs(extents[j][0] - edge) >= HWPUNIT_PER_PX / 2) continue
    const s = crossStart(cells[j])
    const e = crossEnd(cells[j])
    let overlaps = false
    let fitsInside = true
    for (let k = s; k < e; k += 1) {
      if (coveredByBefore.has(k)) overlaps = true
      else fitsInside = false
    }
    if (!overlaps) continue
    if (!fitsInside) return null
    after.push(j)
    for (let k = s; k < e; k += 1) coveredByAfter.add(k)
  }
  if (after.length === 0) return null
  for (const k of coveredByBefore) {
    if (!coveredByAfter.has(k)) return null
  }

  let newEdge = edge + step
  for (const [s, e] of extents) {
    for (const line of [s, e]) {
      if (Math.abs(line - edge) < HWPUNIT_PER_PX / 2) continue
      if (Math.abs(line - newEdge) < HWPUNIT_PER_PX / 2) {
        newEdge = line
        break
      }
    }
  }
  if (axis === 'col') {
    for (const i of step < 0 ? before : after) {
      const [s, e] = extents[i]
      const least = leastOf(cells[i], axis)
      newEdge =
        step < 0
          ? Math.max(newEdge, Math.min(edge, s + least))
          : Math.min(newEdge, Math.max(edge, e - least))
    }
  }
  if (Math.abs(newEdge - edge) < 1) return null

  const next = extents.map(([s, e]) => [s, e])
  for (const i of before) next[i][1] = newEdge
  for (const j of after) next[j][0] = newEdge
  for (const i of before) {
    if (next[i][1] - next[i][0] < MIN_CELL_SIZE) return null
  }
  for (const j of after) {
    if (next[j][1] - next[j][0] < MIN_CELL_SIZE) return null
  }
  return cells.map((c, i) => ({ cellIdx: c.cellIdx, start: next[i][0], end: next[i][1] }))
}

/**
 * Hangul's Shift+↑/↓ on one cell, as Hancom Hangul 2024 writes it (2026-10-31): the cell's
 * bottom moves by `step` from the height it draws at, and the cells right below it, within its
 * columns, move their top with it; the cells beside it stay, so the rows split.
 */
export function moveCellEdge(cells, cellIdx, step) {
  const active = cells.find((cell) => cell.cellIdx === cellIdx)
  if (!active) return null
  const range = {
    startRow: active.row,
    startCol: active.col,
    endRow: active.row + active.rowSpan - 1,
    endCol: active.col + active.colSpan - 1,
  }
  return moveBlockEdge(cells, 'row', range, step, { row: active.row, col: active.col })
}

/**
 * How far a dragged column border may go (`{ min, max }`, page px): no further than where a cell it
 * narrows reaches its least width. `boxes` are the drawn cells the border touches, `leastPx` the
 * least width of one; a cell already below it does not narrow more. Narrows `bounds`.
 */
export function columnDragBounds(boxes, pos, leastPx, bounds) {
  let { min, max } = bounds
  for (const box of boxes) {
    const least = leastPx(box)
    if (!Number.isFinite(least)) continue
    const right = box.x + box.w
    if (Math.abs(right - pos) <= 1) min = Math.max(min, Math.min(pos, box.x + least))
    else if (Math.abs(box.x - pos) <= 1) max = Math.min(max, Math.max(pos, right - least))
  }
  return { min, max }
}

/**
 * A block's range grown over the merged cells it cuts through, so it names the columns and rows
 * its cells really span (a block on a cell merged over two columns covers both).
 */
export function coveringRange(cells, range) {
  let { startRow, startCol, endRow, endCol } = range
  for (let grown = true; grown;) {
    grown = false
    for (const cell of cells) {
      const lastRow = cell.row + cell.rowSpan - 1
      const lastCol = cell.col + cell.colSpan - 1
      const overlaps =
        cell.row <= endRow && lastRow >= startRow && cell.col <= endCol && lastCol >= startCol
      if (!overlaps) continue
      if (cell.row < startRow || lastRow > endRow || cell.col < startCol || lastCol > endCol) {
        startRow = Math.min(startRow, cell.row)
        endRow = Math.max(endRow, lastRow)
        startCol = Math.min(startCol, cell.col)
        endCol = Math.max(endCol, lastCol)
        grown = true
      }
    }
  }
  return { startRow, startCol, endRow, endCol }
}
