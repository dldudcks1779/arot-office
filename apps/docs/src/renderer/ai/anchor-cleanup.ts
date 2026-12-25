import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { renumber, type AiNotesAccess, type NoteKind } from './note-ops'

export interface AnchorCleanupAccess {
  notes?: AiNotesAccess
  comments?: { remove?(id: string): boolean }
}

export interface Anchored {
  notes: Map<string, { kind: NoteKind; id: string }>
  comments: Set<string>
}

export function emptyAnchors(): Anchored {
  return { notes: new Map(), comments: new Set() }
}

export const COMMENT_ENDPOINTS = ['commentStarts', 'commentEnds'] as const

export function collectAnchor(node: ProseMirrorNode, anchors: Anchored, endpoints = false): void {
  if (node.type.name === 'docNoteRef') {
    const kind = node.attrs.kind as NoteKind
    const id = String(node.attrs.id)
    anchors.notes.set(`${kind}:${id}`, { kind, id })
  }
  if (node.isInline) {
    const mark = node.marks.find((m) => m.type.name === 'comment')
    for (const id of String(mark?.attrs.ids ?? '').split(' ')) if (id) anchors.comments.add(id)
  }
  if (endpoints) {
    for (const key of COMMENT_ENDPOINTS) {
      const ids = node.attrs[key]
      if (Array.isArray(ids)) for (const id of ids) anchors.comments.add(String(id))
    }
  }
}

export function renumberNotes(tr: Transaction): void {
  renumber(tr, 'footnote')
  renumber(tr, 'endnote')
}

/** Only clean up candidates from the edit, and only after dispatch has accepted it. */
export function settleAnchors(editor: Editor, before: Anchored, access: AnchorCleanupAccess): void {
  const notes = access.notes
  const comments = access.comments
  if ((!notes || before.notes.size === 0) && (!comments?.remove || before.comments.size === 0))
    return
  const live = emptyAnchors()
  editor.state.doc.descendants((node) => collectAnchor(node, live, true))
  if (notes) {
    for (const [key, { kind, id }] of before.notes) {
      if (live.notes.has(key)) continue
      if ((notes.protectedMarkBlock?.(kind, id) ?? null) !== null) continue
      if (notes.list(kind).some((n) => n.id === id)) notes.remove(kind, id)
    }
  }
  for (const id of before.comments) {
    if (!live.comments.has(id)) comments?.remove?.(id)
  }
}
