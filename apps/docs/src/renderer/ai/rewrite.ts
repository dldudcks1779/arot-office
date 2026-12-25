import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { PmMark, PmNode } from '../editor/convert'
import {
  collectAnchor,
  COMMENT_ENDPOINTS,
  emptyAnchors,
  renumberNotes,
  settleAnchors,
  type Anchored,
  type AnchorCleanupAccess,
} from './anchor-cleanup'
import { isTrackedDeleted } from './doc-utils'
import { baseTextStyle } from './inherit-formatting'
import {
  addItems,
  emptyInventory,
  keepIssuesMessage,
  keepTallyText,
  parseDrop,
  projectInline,
  recordShown,
  restoreBlocks,
  restoreInline,
  wasShown,
  widenToItems,
  LINK_MARK,
  type KeepInventory,
  type TextItem,
} from './keep-tokens'
import {
  blockRangePositions,
  blockReplacementTr,
  carryParagraphAnchors,
  guardPlainTextRewrite,
  inheritBlockFormatting,
  inlineReplacementTr,
  isProtectedRewriteBlock,
  modelViewOfRange,
  parseHtmlFragment,
  parseInlineFragment,
  restoreUnchangedCode,
  type AiTrack,
  type NumIds,
} from './protocol'
import { redactTextBetween } from './redact-view'

export const READ_MAX_CHARS = 24_000

export interface RewriteRequest {
  html: string
  drop?: unknown
}

export interface RewriteEnv extends AnchorCleanupAccess {
  track?: AiTrack
}

export interface RewriteOutcome {
  ok: boolean
  output: string
}

const fail = (output: string): RewriteOutcome => ({ ok: false, output })
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text

/**
 * read_blocks: the model view of a range, paged. The range counts as shown
 * once the read reaches its end, which is what lets a rewrite of formatted
 * blocks through.
 */
export function readBlocks(
  editor: Editor,
  range: { start: number; end: number },
  offset: number,
): RewriteOutcome {
  const html = modelViewOfRange(editor, range.start, range.end).html
  if (offset > 0 && offset >= html.length) {
    return fail(`offset ${offset} is beyond the content (${html.length} characters in total)`)
  }
  const slice = html.slice(offset, offset + READ_MAX_CHARS)
  const end = offset + slice.length
  if (end >= html.length) {
    const blocks: ProseMirrorNode[] = []
    for (let i = range.start; i <= range.end; i++) blocks.push(editor.state.doc.child(i))
    recordShown(editor, blocks)
  }
  const note =
    end < html.length
      ? `\n…(truncated: ${html.length} characters in total, call read_blocks again with offset=${end} to continue)`
      : offset > 0
        ? `\n(end of range: ${html.length} characters in total)`
        : ''
  if (slice) return { ok: true, output: slice + note }
  let deletedBlocks = 0
  for (let i = range.start; i <= range.end; i++) {
    if (isTrackedDeleted(editor.state.doc.child(i))) deletedBlocks++
  }
  return {
    ok: true,
    output:
      deletedBlocks > 0
        ? `(the ${deletedBlocks} block(s) in this range are pending tracked deletions — that text is already deleted and hidden from reads; do not delete or rewrite it again)`
        : '(range is empty)',
  }
}

function whereIsIn(editor: Editor): (key: string) => number | null {
  let all: KeepInventory | null = null
  return (key) => {
    all ??= modelViewOfRange(editor, 0, editor.state.doc.childCount - 1).inventory
    return all.entries.get(key)?.blockIndex ?? null
  }
}

function anchoredIn(doc: ProseMirrorNode, from: number, to: number): Anchored {
  const anchors = emptyAnchors()
  doc.nodesBetween(from, to, (node) => collectAnchor(node, anchors))
  doc.forEach((block) => {
    for (const key of COMMENT_ENDPOINTS) {
      const ids = block.attrs?.[key]
      if (Array.isArray(ids)) for (const id of ids) anchors.comments.delete(String(id))
    }
  })
  return anchors
}

function trackedCommentNote(env: RewriteEnv, before: Anchored): string {
  return env.track && before.comments.size > 0
    ? ' As a tracked change, the comments stay on the original (struck-through) text, not on the new text; accepting the change removes them, as in Word.'
    : ''
}

function blocksBetween(doc: ProseMirrorNode, from: number, to: number): ProseMirrorNode[] {
  const out: ProseMirrorNode[] = []
  doc.forEach((node, offset) => {
    if (offset >= from && offset + node.nodeSize <= to) out.push(node)
  })
  return out
}

export function rewriteBlocks(
  editor: Editor,
  range: { start: number; end: number },
  req: RewriteRequest,
  env: RewriteEnv & { numIds: NumIds; format?: 'literal-html' },
): RewriteOutcome {
  const label = `blocks ${range.start}-${range.end}`
  const doc = editor.state.doc
  const protectedIndexes: number[] = []
  for (let i = range.start; i <= range.end; i++) {
    if (isProtectedRewriteBlock(doc.child(i))) protectedIndexes.push(i)
  }
  if (protectedIndexes.length > 0) {
    return fail(
      `Not applied: protected block(s) ${protectedIndexes.join(', ')} in ${label}. Split the rewrite into separate replace_blocks calls that exclude those blocks.`,
    )
  }
  if (env.format === 'literal-html') {
    try {
      const parsed = parseHtmlFragment(req.html, env.numIds)
      if (parsed.length === 0) return fail('html did not parse into any content blocks')
      const code = guardPlainTextRewrite(doc, range.start, range.end, parsed, !!env.track)
      const nodes = inheritBlockFormatting(editor, range.start, range.end, parsed, !env.track)
      restoreUnchangedCode(nodes, code, range.start)
      if (!env.track) carryParagraphAnchors(doc, range.start, range.end, nodes)
      const built = blockReplacementTr(editor, range.start, range.end, nodes, env.track)
      if ('error' in built) return fail(built.error)
      editor.view.dispatch(built.tr)
      return {
        ok: true,
        output: `Replaced ${label} with ${nodes.length} block(s); the new blocks kept the replaced blocks' formatting. Block indexes have changed; use get_document_context if needed.`,
      }
    } catch (e) {
      return fail(errorText(e))
    }
  }
  const view = modelViewOfRange(editor, range.start, range.end)
  const unread = view.formatted.filter((i) => !wasShown(editor, doc.child(i)))
  if (unread.length > 0) {
    const read = readBlocks(editor, range, 0)
    return fail(
      `Not applied: ${unread.length > 1 ? 'blocks' : 'block'} ${unread.join(', ')} ${unread.length > 1 ? 'carry' : 'carries'} formatting, notes or pictures the block list does not show. ` +
        `Rewrite from this HTML (the same as read_blocks ${range.start}-${range.end}) and keep its tokens:\n${read.output}`,
    )
  }
  const inv = view.inventory
  const drop = parseDrop(req.drop, inv)
  if (Array.isArray(drop)) return fail(keepIssuesMessage(drop, inv, label))
  let parsed: PmNode[]
  let code: ReturnType<typeof guardPlainTextRewrite>
  try {
    parsed = parseHtmlFragment(req.html, env.numIds, 'tokens')
    if (parsed.length === 0) return fail('html did not parse into any content blocks')
    code = guardPlainTextRewrite(doc, range.start, range.end, parsed, !!env.track)
  } catch (e) {
    return fail(errorText(e))
  }
  const inherited = inheritBlockFormatting(editor, range.start, range.end, parsed, !env.track)
  const restored = restoreBlocks(inherited, inv, drop)
  if (!restored.ok) return fail(keepIssuesMessage(restored.issues, inv, label, whereIsIn(editor)))

  const { from, to } = blockRangePositions(editor, range.start, range.end)
  const before = anchoredIn(doc, from, to)
  let built: ReturnType<typeof blockReplacementTr>
  try {
    restoreUnchangedCode(restored.nodes, code, range.start)
    if (!env.track) carryParagraphAnchors(doc, range.start, range.end, restored.nodes)
    built = blockReplacementTr(
      editor,
      range.start,
      range.end,
      restored.nodes,
      env.track,
      restored.once,
    )
  } catch (e) {
    return fail(errorText(e))
  }
  if ('error' in built) return fail(built.error)
  if (before.notes.size > 0) renumberNotes(built.tr)
  editor.view.dispatch(built.tr)
  if (!env.track) settleAnchors(editor, before, env)
  recordShown(editor, blocksBetween(editor.state.doc, built.inserted.from, built.inserted.to))
  const tally = keepTallyText(inv, restored.used, drop)
  return {
    ok: true,
    output: `Replaced ${label} with ${restored.nodes.length} block(s); they took the paragraph formatting and base text style of the blocks they replace.${tally ? ` ${tally}` : ''}${trackedCommentNote(env, before)} Block indexes have changed; use get_document_context if needed.`,
  }
}

const TAG_MARKS = new Set(['bold', 'italic', 'underline', 'strike'])

/**
 * replace_selection inside one text block. Text the fragment writes without a
 * span or tags of its own continues the replaced text: its span, its style,
 * and (when the fragment writes no tags or links at all) its tags and link.
 */
export function rewriteSelection(
  editor: Editor,
  range: { from: number; to: number },
  req: RewriteRequest,
  env: RewriteEnv,
): RewriteOutcome {
  const doc = editor.state.doc
  const $from = doc.resolve(range.from)
  const blockIndex = $from.index(0)
  const start = $from.start()
  const real = doc.child(blockIndex).toJSON() as PmNode
  const base = baseTextStyle(real.content)
  const items = projectInline(real.content ?? [], base)
  const sel = widenToItems(items, range.from - start, range.to - start)
  const inv = emptyInventory()
  addItems(inv, items, blockIndex, sel)
  const label = `the selected text of block ${blockIndex}`
  const drop = parseDrop(req.drop, inv)
  if (Array.isArray(drop)) return fail(keepIssuesMessage(drop, inv, label))
  let inline: PmNode[]
  try {
    inline = parseInlineFragment(req.html, 'tokens')
  } catch (e) {
    return fail(errorText(e))
  }
  if (inline.length === 0) return fail('html did not parse into any text')

  const anchor =
    items.find(
      (it): it is TextItem =>
        it.kind === 'text' && it.from + it.text.length > sel.from && it.from < sel.to,
    ) ?? null
  const anchorMarks: PmMark[] = anchor?.node.marks ?? []
  const restored = restoreInline(inline, inv, drop, {
    style: anchor
      ? anchor.span
        ? base.mark
        : (anchorMarks.find((m) => m.type === 'docTextStyle') ?? null)
      : base.mark,
    span: anchor?.span ?? null,
    tags: anchorMarks.filter((m) => TAG_MARKS.has(m.type)),
    link: anchor?.link ?? null,
    styled: inline.some((n) =>
      (n.marks ?? []).some(
        (m) => TAG_MARKS.has(m.type) || m.type === 'link' || m.type === LINK_MARK,
      ),
    ),
  })
  if (!restored.ok) return fail(keepIssuesMessage(restored.issues, inv, label, whereIsIn(editor)))

  let nodes: ProseMirrorNode[]
  try {
    nodes = restored.nodes.map((n) => editor.schema.nodeFromJSON(n))
  } catch (e) {
    return fail(errorText(e))
  }
  const from = start + sel.from
  const to = start + sel.to
  const oldText = redactTextBetween(editor.getJSON(), from, to, ' ')
  const before = anchoredIn(doc, from, to)
  const tr = inlineReplacementTr(editor, from, to, nodes, env.track, restored.once)
  if (before.notes.size > 0) renumberNotes(tr)
  editor.view.dispatch(tr)
  if (!env.track) settleAnchors(editor, before, env)
  const { from: newFrom, to: newTo } = editor.state.selection
  const newText = redactTextBetween(editor.getJSON(), newFrom, newTo, ' ')
  const tally = keepTallyText(inv, restored.used, drop)
  return {
    ok: true,
    output: `Replaced the selected text in block ${blockIndex}: "${clip(oldText, 200)}" → "${clip(newText, 200)}". The rest of the block is unchanged; the new text is now selected.${tally ? ` ${tally}` : ''}${trackedCommentNote(env, before)}`,
  }
}
