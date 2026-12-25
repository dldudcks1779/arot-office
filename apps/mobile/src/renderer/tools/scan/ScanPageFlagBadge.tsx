/**
 * Diagnostic page flag badge and one-line explanation bar (spec section 6.4).
 *
 * Maps real engine render diagnostics (`dewarpFailed`, `splitFailed`, `fingerOverText`) and
 * capture diagnostics (`possibleDuplicate`) onto thumbnail indicators and plain-language
 * explanations, recomputing flags whenever a page or its source settings are edited.
 */
import type {
  ScanDraftPage,
  ScanDraftSource,
  ScanPageFlag,
  ScanRenderDiagnostics,
  ScanSourceDiagnostics,
} from '@genoffice/mobile-bridge/scan'
import { ScanWarningIcon } from '../../components/icons/scanReview'
import { InlineNotice, iconPx } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'

export const SCAN_PAGE_FLAG_ORDER: readonly ScanPageFlag[] = [
  'dewarpFailed',
  'splitFailed',
  'fingerOverText',
  'possibleDuplicate',
]

export interface ScanFlagCopy {
  readonly title: MobileStringKey
  readonly desc: MobileStringKey
}

const FLAG_COPY: Record<ScanPageFlag, ScanFlagCopy> = {
  dewarpFailed: {
    title: 'scanFlagDewarpFailedTitle',
    desc: 'scanFlagDewarpFailedDesc',
  },
  splitFailed: {
    title: 'scanFlagSplitFailedTitle',
    desc: 'scanFlagSplitFailedDesc',
  },
  fingerOverText: {
    title: 'scanFlagFingerOverTextTitle',
    desc: 'scanFlagFingerOverTextDesc',
  },
  possibleDuplicate: {
    title: 'scanFlagPossibleDuplicateTitle',
    desc: 'scanFlagPossibleDuplicateDesc',
  },
}

export function scanFlagCopy(flag: ScanPageFlag): ScanFlagCopy {
  return FLAG_COPY[flag]
}

export function diagnosticsToPageFlags(
  diagnostics:
    | Pick<
        ScanSourceDiagnostics,
        'dewarpFailed' | 'splitFailed' | 'fingerOverText' | 'possibleDuplicate'
      >
    | null
    | undefined,
): ScanPageFlag[] {
  if (!diagnostics) return []
  const out: ScanPageFlag[] = []
  if (diagnostics.dewarpFailed) out.push('dewarpFailed')
  if (diagnostics.splitFailed) out.push('splitFailed')
  if (diagnostics.fingerOverText) out.push('fingerOverText')
  if (diagnostics.possibleDuplicate) out.push('possibleDuplicate')
  return out
}

/**
 * Resolves the active diagnostic flags for a page in canonical order.
 * When live `renderDiagnostics` from `scan-engine` is present for the page's current settings,
 * engine-computed flags (`dewarpFailed`, `splitFailed`, `fingerOverText`) come directly from it
 * so edits immediately recompute or clear stale flags.
 */
export function resolvePageFlags(
  page: Pick<ScanDraftPage, 'flags' | 'damaged'>,
  source?: Pick<ScanDraftSource, 'diagnostics'> | null,
  renderDiagnostics?: ScanRenderDiagnostics | null,
): ScanPageFlag[] {
  if (page.damaged) return []
  const active = new Set<ScanPageFlag>()
  if (renderDiagnostics) {
    for (const flag of diagnosticsToPageFlags(renderDiagnostics)) {
      active.add(flag)
    }
    if (page.flags.includes('possibleDuplicate') || source?.diagnostics.possibleDuplicate) {
      active.add('possibleDuplicate')
    }
  } else {
    for (const flag of page.flags) active.add(flag)
    for (const flag of diagnosticsToPageFlags(source?.diagnostics)) {
      active.add(flag)
    }
  }
  return SCAN_PAGE_FLAG_ORDER.filter((flag) => active.has(flag))
}

export interface ScanPageFlagBadgeProps {
  readonly flags: readonly ScanPageFlag[]
  readonly pageIndex: number
  readonly active: boolean
  readonly onToggle: () => void
}

/** Small indicator button overlaid on a thumbnail when a page carries diagnostic flags. */
export function ScanPageFlagBadge({ flags, pageIndex, active, onToggle }: ScanPageFlagBadgeProps) {
  const { t } = useMobileLocale()
  if (flags.length === 0) return null

  const label = flags.map((f) => t(FLAG_COPY[f].title)).join(', ')

  return (
    <button
      type="button"
      className="scan-flag-badge-btn"
      aria-label={`${t('scanFlagBadgeLabel')}: ${label}`}
      aria-expanded={active}
      title={label}
      data-flags={flags.join(',')}
      data-testid={`scan-page-flag-${pageIndex}`}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      <span className="scan-flag-badge-pill">
        <ScanWarningIcon size={iconPx('s')} />
        {flags.length > 1 && <span className="scan-flag-badge-count">{flags.length}</span>}
      </span>
    </button>
  )
}

export interface ScanPageFlagExplainBarProps {
  readonly flags: readonly ScanPageFlag[]
  readonly testId?: string
}

/** One-line explanation notice shown when the user taps a page flag badge or edits a flagged page. */
export function ScanPageFlagExplainBar({
  flags,
  testId = 'scan-flag-explanation',
}: ScanPageFlagExplainBarProps) {
  const { t } = useMobileLocale()
  if (flags.length === 0) return null

  const message = flags.map((f) => `${t(FLAG_COPY[f].title)} — ${t(FLAG_COPY[f].desc)}`).join(' · ')

  return <InlineNotice tone="warning" message={message} testId={testId} />
}
