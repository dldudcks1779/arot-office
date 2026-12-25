/**
 * Read a PDF named destination's 1-based page number directly from a PDF buffer.
 *
 * Chromium's Skia PDF backend emits uncompressed Catalog, Pages, and Dests
 * objects when an internal fragment link (`<a href="#id">`) points to an
 * element. Reading them directly avoids adding extra runtime dependencies to
 * the HTML main bundle while keeping cursor-page lookup in the main process.
 */

const OBJ_HEADER_RE = /(?:^|[\r\n])(\d+)\s+\d+\s+obj\b/g
const REF_RE = /(\d+)\s+\d+\s+R\b/g

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Encode a marker id as a PDF name token (escape `#` and whitespace/delimiters). */
function toPdfName(id: string): string {
  return id.replace(
    /[^!-~]|[#()<>[\]{}/%]/g,
    (ch) => `#${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  )
}

/**
 * Index each indirect object's non-stream header slice by object number.
 * Stream payloads are skipped so binary bytes are never scanned as PDF syntax.
 */
function indexPdfObjects(raw: string): Map<number, string> {
  const objects = new Map<number, string>()
  OBJ_HEADER_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = OBJ_HEADER_RE.exec(raw)) !== null) {
    const objNum = Number(match[1])
    const bodyStart = match.index + match[0].length
    const endObjIdx = raw.indexOf('endobj', bodyStart)
    if (endObjIdx < 0) break
    const streamIdx = raw.indexOf('stream', bodyStart)
    if (streamIdx >= 0 && streamIdx < endObjIdx) {
      objects.set(objNum, raw.slice(bodyStart, streamIdx))
      const endStreamIdx = raw.indexOf('endstream', streamIdx + 6)
      const afterStream = endStreamIdx >= 0 ? raw.indexOf('endobj', endStreamIdx + 9) : endObjIdx
      OBJ_HEADER_RE.lastIndex = (afterStream >= 0 ? afterStream : endObjIdx) + 6
    } else {
      objects.set(objNum, raw.slice(bodyStart, endObjIdx))
      OBJ_HEADER_RE.lastIndex = endObjIdx + 6
    }
  }
  return objects
}

function collectPageObjNums(
  objects: ReadonlyMap<number, string>,
  pagesObjNum: number,
  out: number[],
  visited: Set<number>,
): void {
  if (visited.has(pagesObjNum)) return
  visited.add(pagesObjNum)
  const body = objects.get(pagesObjNum)
  if (!body) return
  const kidsMatch = /\/Kids\s*\[([\s\S]*?)\]/.exec(body)
  if (!kidsMatch) return
  REF_RE.lastIndex = 0
  let refMatch: RegExpExecArray | null
  while ((refMatch = REF_RE.exec(kidsMatch[1]!)) !== null) {
    const kidNum = Number(refMatch[1])
    const kidBody = objects.get(kidNum)
    if (kidBody && /\/Type\s*\/Pages\b/.test(kidBody)) {
      collectPageObjNums(objects, kidNum, out, visited)
    } else {
      out.push(kidNum)
    }
  }
}

function pageRefFromDestinationValue(
  objects: ReadonlyMap<number, string>,
  value: string,
  depth = 0,
): number | null {
  if (depth > 4) return null
  const arrayRef = /^\s*\[\s*(\d+)\s+\d+\s+R\b/.exec(value)
  if (arrayRef) return Number(arrayRef[1])
  const dictRef = /^\s*<<[\s\S]*?\/D\s*\[\s*(\d+)\s+\d+\s+R\b/.exec(value)
  if (dictRef) return Number(dictRef[1])
  const indirect = /^\s*(\d+)\s+\d+\s+R\b/.exec(value)
  if (indirect) {
    const target = objects.get(Number(indirect[1]))
    if (target) return pageRefFromDestinationValue(objects, target, depth + 1)
  }
  return null
}

function findDestPageRefInDict(
  objects: ReadonlyMap<number, string>,
  dictText: string,
  markerId: string,
): number | null {
  const nameKey = escapeRegExp(toPdfName(markerId))
  const literalKey = escapeRegExp(markerId)
  // Match either `/markerId <dest>` (Catalog /Dests) or `(markerId) <dest>` (/Names tree).
  const keyRe = new RegExp(`(?:\\/${nameKey}(?=[\\s\\[<(\\/])|\\(${literalKey}\\))`, 'g')
  let match: RegExpExecArray | null
  while ((match = keyRe.exec(dictText)) !== null) {
    const tail = dictText.slice(match.index + match[0].length, match.index + match[0].length + 256)
    const ref = pageRefFromDestinationValue(objects, tail)
    if (ref !== null) return ref
  }
  return null
}

function findInNameTree(
  objects: ReadonlyMap<number, string>,
  treeObjNum: number,
  markerId: string,
  visited: Set<number>,
): number | null {
  if (visited.has(treeObjNum)) return null
  visited.add(treeObjNum)
  const body = objects.get(treeObjNum)
  if (!body) return null
  const namesMatch = /\/Names\s*\[([\s\S]*?)\]/.exec(body)
  if (namesMatch) {
    const found = findDestPageRefInDict(objects, namesMatch[1]!, markerId)
    if (found !== null) return found
  }
  const kidsMatch = /\/Kids\s*\[([\s\S]*?)\]/.exec(body)
  if (kidsMatch) {
    REF_RE.lastIndex = 0
    let refMatch: RegExpExecArray | null
    while ((refMatch = REF_RE.exec(kidsMatch[1]!)) !== null) {
      const found = findInNameTree(objects, Number(refMatch[1]), markerId, visited)
      if (found !== null) return found
    }
  }
  return null
}

/**
 * Find the 1-based page number targeted by PDF named destination `markerId`,
 * or null when the destination is absent or unreadable.
 */
export function findPdfDestinationPage(pdf: Uint8Array, markerId: string): number | null {
  if (!markerId || pdf.byteLength === 0) return null
  const raw = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength).toString('latin1')
  const objects = indexPdfObjects(raw)

  let catalogBody: string | null = null
  for (const body of objects.values()) {
    if (/\/Type\s*\/Catalog\b/.test(body)) {
      catalogBody = body
      break
    }
  }
  if (!catalogBody) return null

  const pagesRef = /\/Pages\s+(\d+)\s+\d+\s+R\b/.exec(catalogBody)
  if (!pagesRef) return null
  const pageObjNums: number[] = []
  collectPageObjNums(objects, Number(pagesRef[1]), pageObjNums, new Set())
  if (pageObjNums.length === 0) return null

  let destPageObj: number | null = null

  // 1. Catalog /Dests (Chromium / Skia's format: `/Dests N 0 R` or inline dict)
  const destsIndirect = /\/Dests\s+(\d+)\s+\d+\s+R\b/.exec(catalogBody)
  if (destsIndirect) {
    const destsBody = objects.get(Number(destsIndirect[1]))
    if (destsBody) destPageObj = findDestPageRefInDict(objects, destsBody, markerId)
  } else {
    const destsInline = /\/Dests\s*<<([\s\S]*?)>>/.exec(catalogBody)
    if (destsInline) destPageObj = findDestPageRefInDict(objects, destsInline[1]!, markerId)
  }

  // 2. Catalog /Names -> /Dests name tree (fallback for non-Skia PDFs)
  if (destPageObj === null) {
    const namesIndirect = /\/Names\s+(\d+)\s+\d+\s+R\b/.exec(catalogBody)
    const namesBody = namesIndirect ? objects.get(Number(namesIndirect[1])) : catalogBody
    if (namesBody) {
      const destTreeRef = /\/Dests\s+(\d+)\s+\d+\s+R\b/.exec(namesBody)
      if (destTreeRef) {
        destPageObj = findInNameTree(objects, Number(destTreeRef[1]), markerId, new Set())
      }
    }
  }

  if (destPageObj === null) return null
  const idx = pageObjNums.indexOf(destPageObj)
  return idx >= 0 ? idx + 1 : null
}
