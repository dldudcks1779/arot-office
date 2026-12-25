/**
 * Annotation text boxes typed in this session and not saved yet, as items of the
 * PC annotation panel (spec S15): listed like a saved text box, by its first two
 * lines, with the whole text for export. A rewrite's replacing box is one of them.
 */
import type { TFunc } from '../i18n/locale'
import type { LocalDrawing } from '../DrawLayer'
import { subtypeLabel, type AnnotItemDraft } from '../annot-panel/items'

export function pendingFreeTextDrafts(
  drawings: readonly LocalDrawing[],
  t: TFunc,
): AnnotItemDraft[] {
  const out: AnnotItemDraft[] = []
  for (const d of drawings) {
    if (d.input.kind !== 'freetext') continue
    const text = d.input.text
    out.push({
      key: `F${d.id}`,
      kind: 'other',
      kindLabel: subtypeLabel('FreeText', t),
      origin: 'unsaved',
      page: d.input.pageIndex,
      rect: d.input.rect,
      color: d.input.color,
      text: text
        .split(/\r\n|\r|\n/)
        .slice(0, 2)
        .join('\n'),
      memo: text,
      createdMs: null,
      target: { type: 'location' },
    })
  }
  return out
}
