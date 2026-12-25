/**
 * A press on a table that stands in a header or a footer.
 *
 * The engine's `hitTest` answers for the body alone: a press on such a table gets the nearest
 * place in the body text. Hangul edits the table there and then. The engine does know the
 * address: a cell path whose first step is the header or footer control
 * (`hitTestInHeaderFooterTarget`), and its by-path calls read and write through it, the way
 * they reach a table inside a table. So a press on the table gets that address.
 */

/** Module specifier the studio-header-footer-cells patch imports; build-studio.mjs aliases it. */
export const HEADER_FOOTER_CELLS_MODULE = '@ieum/header-footer-cells'

/** How far above or below the caret's line the point is; 0 on the line itself. */
function offLine(rect, y) {
  if (!rect) return Infinity
  return Math.max(rect.y - y, y - (rect.y + rect.height), 0)
}

/** The header or footer cell at the point, under the address that can be edited, or null. */
function headerFooterCell(doc, page, x, y) {
  const target = JSON.parse(doc.hitTestHeaderFooter(page, x, y))
  if (!target.hit) return null
  const { sectionIndex, isHeader, applyTo } = target
  const hit = JSON.parse(
    doc.hitTestInHeaderFooterTarget(page, sectionIndex, isHeader, applyTo, x, y),
  )
  if (!hit.hit || !hit.cellPath?.length) return null
  const [first] = hit.cellPath
  return {
    sectionIndex: hit.sectionIndex,
    paragraphIndex: hit.paraIndex,
    charOffset: hit.charOffset,
    parentParaIndex: hit.parentParaIndex,
    controlIndex: first.controlIndex,
    cellIndex: first.cellIndex,
    cellParaIndex: first.cellParaIndex,
    cellPath: hit.cellPath,
    cursorRect: hit.cursorRect,
  }
}

/**
 * The engine's answer to a press, or the header or footer cell when that is what was pressed.
 * A table of the header may reach over the body (a frame around the page): the text nearer to
 * the point has it, and a body line wins on its own height.
 */
export function bodyOrHeaderFooterHit(doc, page, x, y, hit) {
  const inBody = offLine(hit.cursorRect, y)
  if (inBody === 0) return hit
  const cell = headerFooterCell(doc, page, x, y)
  return cell && offLine(cell.cursorRect, y) < inBody ? cell : hit
}

/**
 * Whether the point is on a table cell of the header or footer `target` names (the studio's
 * `hitTestHeaderFooter` answer). Such a press edits the cell; the header's own editing mode
 * reaches only the paragraphs beside the table, so it would put the letters there.
 */
export function pressesHeaderFooterCell(wasm, page, x, y, target) {
  const { sectionIndex, isHeader, applyTo } = target
  if (!target.hit || sectionIndex === undefined || isHeader === undefined) return false
  if (applyTo === undefined) return false
  const hit = wasm.hitTestInHeaderFooterTarget(page, sectionIndex, isHeader, applyTo, x, y)
  return Boolean(hit.hit && hit.cellPath?.length)
}

/**
 * Whether a cell path starts at a header or footer control of the body paragraph `ppi`, as the
 * addresses above do. The engine's text calls follow such a path; its table calls do not.
 */
export function leadsThroughHeaderFooter(wasm, { sec, ppi, cellPath }) {
  if ((cellPath?.length ?? 0) < 2 || ppi === undefined) return false
  const first = cellPath[0].controlIndex
  const items = wasm?.getHeaderFooterList?.(sec, true, 0)?.items ?? []
  return items.some((item) => {
    if (item.sectionIdx !== sec) return false
    const at = JSON.parse(wasm.getHeaderFooter(sec, item.isHeader, item.applyTo))
    return at.exists && at.paraIndex === ppi && at.controlIndex === first
  })
}

/**
 * The links a deletion in a paragraph has to look out for. The engine's link reader follows
 * tables and text boxes but not a header or footer, and its refusal failed the first Backspace
 * in such a cell. There the fields the deletion touches stand in for the links: either way the
 * caller keeps the whole paragraph for undo instead of only the letters.
 */
export function linksForDeletion(wasm, target, position, count) {
  const { sectionIndex: sec, parentParaIndex: ppi, cellPath } = position
  if (!leadsThroughHeaderFooter(wasm, { sec, ppi, cellPath })) {
    return wasm.getHyperlinkContext(target)
  }
  const links = []
  for (let at = position.charOffset; at <= position.charOffset + count; at += 1) {
    const field = wasm.getFieldInfoAt({ ...position, charOffset: at })
    if (field.inField) links.push({ start: field.startCharIdx, end: field.endCharIdx })
  }
  return { links }
}
