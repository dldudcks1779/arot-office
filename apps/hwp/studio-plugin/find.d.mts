import type { HwpDocument } from '@rhwp/core'

export type FindScopeKind = 'body' | 'table' | 'textbox' | 'footnote' | 'endnote'

export type FindUnsupportedScope = 'nested_table' | 'footnote' | 'endnote'

export interface FindCellStep {
  controlIndex: number
  cellIndex: number
  cellParaIndex: number
}

export interface FindCharFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  font?: string
  size?: number
  color?: string
}

export interface FindOptions {
  query?: string
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
  style?: string | null
  charFormat?: FindCharFormat | null
}

export interface FindMatch {
  index: number
  kind: FindScopeKind
  sec: number
  para: number
  path?: FindCellStep[]
  noteControl?: number
  notePara?: number
  noteNumber?: number
  anchorOffset?: number
  offset: number
  length: number
  matchText: string
  beforeText: string
  afterText: string
  page: number
  /** The page is still the host paragraph's page until the workpane resolves it. */
  detailsPending?: true
  pendingCellList?: number
  spansObject?: true
  inCitation?: true
}

export type FindResult =
  | {
      ok: true
      total: number
      matches: FindMatch[]
      unsupportedScopes?: FindUnsupportedScope[]
    }
  | { ok: false; reason: 'invalid_regex'; error: string }

export interface FindReplaceTarget {
  kind: FindScopeKind
  sec: number
  para: number
  offset: number
  length: number
  matchText: string
  path?: FindCellStep[]
  noteControl?: number
  notePara?: number
}

export type FindReplaceSelection = 'all' | { indices: number[] } | { targets: FindReplaceTarget[] }

export interface FindPlace {
  sec: number
  para: number
  path?: FindCellStep[]
  kind?: 'footnote' | 'endnote'
  noteControl?: number
  notePara?: number
  offset: number
  length: number
}

export type FindReplaceResult =
  | {
      ok: true
      replaced: number
      skippedObjects: number
      skippedCitations: number
      skippedStale?: number
      firstPlace?: FindPlace
    }
  | { ok: false; reason: 'invalid_regex' | 'bad_replacement'; error: string }

export interface RevealFindResult {
  ok: boolean
  enteredNote?: boolean
}

export declare function findMatches(
  doc: HwpDocument,
  options?: FindOptions,
  deferTableDetails?: boolean,
): FindResult

export declare function findMatchDetails(
  doc: HwpDocument,
  matches: FindMatch[],
  cache?: object,
): Pick<FindMatch, 'page' | 'spansObject'>[]

export declare function replaceFindMatches(
  doc: HwpDocument,
  options: FindOptions,
  replacement: string,
  selection?: FindReplaceSelection,
): FindReplaceResult

export declare function revealFindMatch(services: unknown, match: FindMatch): RevealFindResult
