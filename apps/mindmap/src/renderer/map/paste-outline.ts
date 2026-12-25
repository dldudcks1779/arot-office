import {
  MAX_TOPIC_DEPTH,
  newXmindId,
  outlineToSheets,
  sheetToView,
  type ViewTopic,
} from '@genoffice/xmind-engine'

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]|$)/
const LIST_ITEM = /^(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/

export function pastedOutline(text: string): ViewTopic[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const nonblank = lines.filter((line) => line.trim() !== '')
  if (nonblank.length < 2) return []

  const marker = newXmindId()
  const markdown = nonblank.some(
    (line) => HEADING.test(line) || LIST_ITEM.test(line.trimStart()) || FENCE.test(line),
  )
  const source = markdown ? markSections(lines, marker) : asList(nonblank)
  const sheets = outlineToSheets(source, { untitled: marker })
  return sheets.flatMap((sheet, index) => {
    const { root, title } = sheetToView(sheet, index)
    if (!markdown) return root.title === marker ? root.children : [root]

    const children = root.children.filter((topic) => topic.title !== marker)
    if (title === marker) return children
    // A section with no outer topic promotes the marker, along with its note.
    return [{ ...root, title, children }]
  })
}

function asList(lines: string[]): string {
  const ancestors: number[] = []
  return lines
    .map((line) => {
      let column = 0
      for (const char of line) {
        if (char === ' ') column++
        else if (char === '\t') column += 4 - (column % 4)
        else break
      }
      while (ancestors.length > 0 && ancestors[ancestors.length - 1]! >= column) ancestors.pop()
      const depth = Math.min(ancestors.length, MAX_TOPIC_DEPTH)
      ancestors.push(column)
      const title = line.trim().replace(/[!-/:-@[-`{-~]/g, '\\$&')
      return '  '.repeat(depth) + '- ' + title
    })
    .join('\n')
}

/** Keeps each H1 as a branch even when the file parser would promote its only child. */
function markSections(lines: string[], marker: string): string {
  const separator = '- ' + marker
  const result = [separator, '']
  let fence: string | null = null
  for (const line of lines) {
    result.push(line)
    const opening = FENCE.exec(line)
    if (fence !== null) {
      if (
        opening &&
        opening[1]![0] === fence[0] &&
        opening[1]!.length >= fence.length &&
        opening[2]!.trim() === ''
      )
        fence = null
    } else if (opening && (opening[1]![0] !== '`' || !opening[2]!.includes('`'))) {
      fence = opening[1]!
    } else if (HEADING.exec(line)?.[1] === '#') {
      result.push(separator, '')
    }
  }
  return result.join('\n')
}
