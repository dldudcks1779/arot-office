/**
 * What the read-only AI reads of an opened mind map: the sheets as outline
 * text, in the engine's outline shape (the same text PC's "outline" export and
 * AI attachment get). It reads the live session, so unsaved edits are included.
 * Pictures, link previews and ids are not part of it; mind maps have no hidden
 * (redacted) content.
 */
import { sheetToOutline } from '@genoffice/xmind-engine'
import type { DocumentSession } from '../../../../../mindmap/src/renderer/document/session'
import type { ReadOnlyDocReader } from '../../ai/readOnlyDocSkill'

/** `activeSheetKey` names the sheet on screen; its outline is the per-turn context. */
export function createMindmapAiReader(
  session: DocumentSession,
  activeSheetKey: () => string,
): ReadOnlyDocReader {
  const tabs = () => session.tabs()
  const outlineAt = (position: number): string => {
    const tab = tabs()[position]
    if (!tab) throw new Error(`there is no sheet ${position + 1}`)
    return sheetToOutline(session.sheet(tab.key))
  }
  return {
    kindLabel: 'mind map',
    unitNoun: 'sheet',
    context() {
      const list = tabs()
      if (list.length === 0) return ''
      const found = list.findIndex((tab) => tab.key === activeSheetKey())
      return outlineAt(found < 0 ? 0 : found)
    },
    // Units are numbered from 1 in file order; the title is the sheet title.
    units: () => tabs().map((tab, position) => ({ index: position + 1, title: tab.title })),
    readUnit: (index) => outlineAt(index - 1),
  }
}
