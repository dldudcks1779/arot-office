// The PC markup rules (apps/pdf/src/renderer/App.tsx `paintMarkups`,
// `recolorMarkupFromMenu`, `deleteMarkupFromMenu`) as pure op builders over the pending
// edits and the saved markups of each page. The feature dispatches what these return.
// Painting a selection goes through paintPlan.ts instead: on mobile it never deletes.
import type { MarkupInput, MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import { MARKUP_COLORS, quadToRect } from '../../../../../../../pdf/src/renderer/annotations'
import type { SavedMarkupAnnot } from '../../../../../../../pdf/src/renderer/edit-state'
import {
  type LineMarkupType,
  type Rgb,
} from '../../../../../../../pdf/src/renderer/selection-colors'
import type { MarkupMatch } from '../../../../../../../pdf/src/renderer/note-links'
import type { EditSnapshot, Op } from '../../edit/types'

export const MARKUP_TYPES: readonly MarkupType[] = [
  'highlight',
  'underline',
  'squiggly',
  'strikeout',
]

/** A text selection: PDF-space quads by original page index. */
export type SelectionQuads = ReadonlyMap<number, number[][]>

/** A pending or saved text markup (shared with the PC, note-links.ts). */
export type { MarkupMatch }

/** What the rules read: the pending edits and the markups saved in the file per page. */
export interface MarkupWorld {
  readonly edits: EditSnapshot
  readonly saved: (pageIndex: number) => readonly SavedMarkupAnnot[]
}

/** /Subj of saved markups by object number (an accepted AI highlight's category). */
export type SubjectMap = ReadonlyMap<number, string>

const pendingDeleted = (edits: EditSnapshot): Set<number> =>
  new Set(edits.annotDeletes.map((d) => d.annot.objNum))

/** Saved markups of a page that are not pending deletion. */
export function liveSavedMarkups(world: MarkupWorld, pageIndex: number): SavedMarkupAnnot[] {
  const deleted = pendingDeleted(world.edits)
  return world.saved(pageIndex).filter((a) => !deleted.has(a.objNum))
}

export const markupColorOf = (m: MarkupMatch): Rgb =>
  'pending' in m ? m.pending.color : (m.saved.color ?? [...MARKUP_COLORS[m.saved.type]])

export const markupTypeOf = (m: MarkupMatch): MarkupType =>
  'pending' in m ? m.pending.type : m.saved.type

export const markupPageOf = (m: MarkupMatch): number =>
  'pending' in m ? m.pending.pageIndex : m.saved.pageIndex

const removeOps = (m: MarkupMatch | null): Op[] =>
  m && 'pending' in m
    ? [{ op: 'removeMarkup', id: m.pending.id }]
    : m && 'saved' in m
      ? [{ op: 'deleteSavedAnnot', annot: m.saved }]
      : []

/** Saved markups among the matches (their /Subj must be read before recoloring). */
export const savedOf = (matches: readonly MarkupMatch[]): SavedMarkupAnnot[] =>
  matches.flatMap((m) => ('saved' in m ? [m.saved] : []))

/**
 * Recolor existing markups and add new ones in one batch: a pending markup changes in
 * place, a saved one is replaced by a new markup on the same quads (keeping its /Subj).
 */
export function paintOps(
  color: Rgb,
  recolor: readonly MarkupMatch[],
  add: readonly MarkupInput[],
  subjects: SubjectMap = new Map(),
): Op[] {
  return [
    ...recolor.flatMap((m): Op[] => {
      if ('pending' in m) return [{ op: 'recolorMarkup', id: m.pending.id, color }]
      const subject = subjects.get(m.saved.objNum)
      return [
        { op: 'deleteSavedAnnot', annot: m.saved },
        {
          op: 'addMarkup',
          markup: {
            pageIndex: m.saved.pageIndex,
            type: m.saved.type,
            color,
            quads: m.saved.quads,
            ...(subject ? { subject } : {}),
          },
        },
      ]
    }),
    ...add.map((markup): Op => ({ op: 'addMarkup', markup })),
  ]
}

/** Whoever made this saved markup locked it in the file: nothing changes or deletes it. */
export const isLockedMarkup = (m: MarkupMatch): boolean => 'saved' in m && m.saved.locked === true

/**
 * Whether a batch would change or delete an annotation locked in the file. The op registry
 * refuses such a batch whole; the screens ask first, to say why.
 */
export const touchesLocked = (ops: readonly Op[]): boolean =>
  ops.some((op) => (op.annot as { locked?: true } | undefined)?.locked === true)

/** Delete one markup (the markup sheet). */
export const deleteMarkupOps = (m: MarkupMatch): Op[] => removeOps(m)

/** Recolor one markup (the markup sheet; PC context menu: add new + delete old for saved). */
export const recolorMarkupOps = (m: MarkupMatch, color: Rgb, subjects?: SubjectMap): Op[] =>
  paintOps(color, [m], [], subjects)

const inQuad = (q: readonly number[], x: number, y: number, slack: number): boolean => {
  const [x1, y1, x2, y2] = quadToRect([...q])
  return x >= x1 - slack && x <= x2 + slack && y >= y1 - slack && y <= y2 + slack
}

/**
 * The markup under a PDF point: the newest pending one first, then saved ones not
 * pending deletion. `slack` widens each quad (PDF units) for a finger.
 */
export function markupAt(
  world: MarkupWorld,
  pageIndex: number,
  x: number,
  y: number,
  slack = 0,
): MarkupMatch | null {
  const pending = [...world.edits.markups]
    .reverse()
    .find((m) => m.pageIndex === pageIndex && m.quads.some((q) => inQuad(q, x, y, slack)))
  if (pending) return { pending }
  const saved = liveSavedMarkups(world, pageIndex)
    .reverse()
    .find((a) => a.quads.some((q) => inQuad(q, x, y, slack)))
  return saved ? { saved } : null
}

/** The line markup types (they remember one color each). */
export const isLineMarkup = (type: MarkupType): type is LineMarkupType => type !== 'highlight'
