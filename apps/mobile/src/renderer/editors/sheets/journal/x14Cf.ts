/**
 * Tracks conditional-formatting rules loaded from a file that carry an Excel
 * x14 extension twin (such as x14:dataBar gradient, negative fill color, or
 * axis settings).
 *
 * `packages/xlsx-gateway/src/gateway/xlsx-cf.ts` pairs preserved base blocks
 * with live rules by normalized `sqref`:
 * - editing format on the same range fails the whole save (`appSaveErrX14Cf`),
 * - changing the range or partially clearing it drops the x14 twin silently.
 *
 * Mobile records x14-linked file rules when `readWorkbookRange` returns them,
 * tags the installed Univer `cfId`s under `journalSuppression`, and exposes
 * them to the UI (`isRuleEditable`) and edit gate (`editJournal.ts`).
 */
import type { IConditionFormattingRule } from '@univerjs/sheets-conditional-formatting'
import type { WorkbookRangeResult } from '../../../../../../sheets/src/shared/desktop-api'
import type { LazyWorkbookState } from '../../../../../../sheets/src/renderer/univer-state'

interface CfAreaLike {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

interface X14RuleSignature {
  readonly sqrefKey: string
  readonly ruleType: string
}

const EMPTY_CF_IDS: ReadonlySet<string> = new Set()

/** File-level x14 rule signatures keyed by engine `sessionId` -> `sheetId`. */
const sessionX14Signatures = new Map<string, Map<string, X14RuleSignature[]>>()

/** Live Univer `cfId`s tagged as x14-linked per `LazyWorkbookState` -> `sheetId`. */
const trackedX14CfIds = new WeakMap<LazyWorkbookState, Map<string, Set<string>>>()

/** Remaining unmatched file signatures per `LazyWorkbookState` -> `sheetId`. */
const pendingX14Signatures = new WeakMap<LazyWorkbookState, Map<string, X14RuleSignature[]>>()

/** Canonical order-independent key for a rule's range list. */
export function cfRangesKey(ranges: readonly CfAreaLike[]): string {
  return ranges
    .map((r) => `${r.startRow}:${r.startColumn}:${r.endRow}:${r.endColumn}`)
    .sort()
    .join('|')
}

function toUniverRuleType(fileRuleType: string): string {
  if (fileRuleType === 'dataBar' || fileRuleType === 'colorScale' || fileRuleType === 'iconSet') {
    return fileRuleType
  }
  return 'highlightCell'
}

/**
 * Whether a rule returned by the Rust engine carries merged x14 extension
 * attributes (`worksheet.rs` only populates these fields when an `<x14:id>`
 * links the base `<cfRule>` to an x14 twin in the worksheet `<extLst>`).
 */
export function isX14FileRule(rule: WorkbookRangeResult['conditionalRules'][number]): boolean {
  return (
    rule.negativeSameAsPositive !== undefined ||
    rule.negativeColor !== undefined ||
    rule.gradient !== undefined ||
    rule.axisPosition !== undefined ||
    rule.axisColor !== undefined ||
    rule.cfvos.some((cfvo) => cfvo.kind === 'autoMin' || cfvo.kind === 'autoMax')
  )
}

/** Records the x14-linked conditional rules received from `readWorkbookRange`. */
export function recordFileX14CfRules(
  sessionId: string,
  sheetId: string,
  rules: WorkbookRangeResult['conditionalRules'],
): void {
  const signatures: X14RuleSignature[] = []
  for (const rule of rules) {
    if (!isX14FileRule(rule)) continue
    signatures.push({
      sqrefKey: cfRangesKey(rule.ranges),
      ruleType: toUniverRuleType(rule.ruleType),
    })
  }
  let bySheet = sessionX14Signatures.get(sessionId)
  if (!bySheet) {
    // No cap: evicting an open session would silently drop the delete-only
    // guard; closeWorkbook clears each session's entry instead.
    if (signatures.length === 0) return
    bySheet = new Map()
    sessionX14Signatures.set(sessionId, bySheet)
  }
  if (signatures.length === 0) {
    bySheet.delete(sheetId)
  } else {
    bySheet.set(sheetId, signatures)
  }
}

/** Drops recorded file signatures when an engine session closes. */
export function clearSessionX14CfRules(sessionId: string): void {
  sessionX14Signatures.delete(sessionId)
}

/** Explicitly marks a Univer `cfId` as x14-linked (for tests and tracked installs). */
export function markX14CfRuleId(state: LazyWorkbookState, sheetId: string, cfId: string): void {
  let bySheet = trackedX14CfIds.get(state)
  if (!bySheet) {
    bySheet = new Map()
    trackedX14CfIds.set(state, bySheet)
  }
  let ids = bySheet.get(sheetId)
  if (!ids) {
    ids = new Set()
    bySheet.set(sheetId, ids)
  }
  ids.add(cfId)
}

/**
 * Matches a rule installed during `journalSuppression` against the file's
 * recorded x14 signatures and tags its `cfId` when it matches.
 */
export function tagInstalledX14CfRule(
  state: LazyWorkbookState,
  sheetId: string,
  rule: Pick<IConditionFormattingRule, 'cfId' | 'ranges' | 'rule'>,
): boolean {
  let pendingBySheet = pendingX14Signatures.get(state)
  if (!pendingBySheet) {
    pendingBySheet = new Map()
    pendingX14Signatures.set(state, pendingBySheet)
  }
  let pending = pendingBySheet.get(sheetId)
  if (pending === undefined) {
    const source = sessionX14Signatures.get(state.file.sessionId)?.get(sheetId) ?? []
    pending = [...source]
    pendingBySheet.set(sheetId, pending)
  }
  if (pending.length === 0) return false
  const sqrefKey = cfRangesKey(rule.ranges)
  const ruleType = rule.rule.type
  const matchIndex = pending.findIndex(
    (entry) => entry.sqrefKey === sqrefKey && entry.ruleType === ruleType,
  )
  if (matchIndex < 0) return false
  pending.splice(matchIndex, 1)
  markX14CfRuleId(state, sheetId, rule.cfId)
  return true
}

/** Returns the set of Univer `cfId`s on `sheetId` that are linked to an x14 twin. */
export function getX14CfIds(state: LazyWorkbookState | null, sheetId: string): ReadonlySet<string> {
  if (!state) return EMPTY_CF_IDS
  return trackedX14CfIds.get(state)?.get(sheetId) ?? EMPTY_CF_IDS
}
