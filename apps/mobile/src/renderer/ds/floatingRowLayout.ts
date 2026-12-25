// Where the page pill and the view tools go when they share the bottom of a document.
// Pure: no DOM, no page number, no chapter text. FloatingRow measures and calls it.

export interface FloatingRowInput {
  /** 'shared': the pill is on the tools' row. 'own': the editor keeps a separate row for it. */
  readonly row: 'shared' | 'own'
  /** Inline size the row may use, insets and safe areas taken off; 0 while not measured. */
  readonly available: number
  /** Inline size of the largest set of tools with their labels; 0 without tools. */
  readonly labelledTools: number
  /** The same set as icons only. */
  readonly compactTools: number
  /** Fixed maximum inline size of the pill; 0 without a pill. */
  readonly pillMax: number
  readonly gap: number
}

export interface FloatingRowDecision {
  /** The pill moves one row up; the tools keep their row. */
  readonly pillRaised: boolean
  /** Tool labels are hidden (the spoken names stay). */
  readonly labelsHidden: boolean
  /** Even the icons do not fit: the one row scrolls sideways. */
  readonly toolsScroll: boolean
  /** Rows to keep free at the bottom of the document. */
  readonly reservedRows: 0 | 1 | 2
}

export function floatingRowLayout(input: FloatingRowInput): FloatingRowDecision {
  const { row, available, labelledTools, compactTools, pillMax, gap } = input
  const measured = available > 0
  const hasTools = labelledTools > 0 || compactTools > 0
  const sharedPill = row === 'shared' && pillMax > 0

  const pillRaised = measured && sharedPill && hasTools && pillMax + gap + labelledTools > available
  const labelsHidden = measured && labelledTools > available
  const toolsScroll = measured && compactTools > available
  const reservedRows = pillRaised ? 2 : hasTools || sharedPill ? 1 : 0
  return { pillRaised, labelsHidden, toolsScroll, reservedRows }
}
