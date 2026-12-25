import type { RefObject } from 'react'
import type { TFunc } from './i18n/locale'

/** What the last replacement did; shown under the row until the search changes */
export type ReplaceStatus =
  | {
      kind: 'done'
      replaced: number
      skipped: number
      /** Page numbers where a line grew past the text area or into its neighbour */
      longPages: number[]
    }
  | { kind: 'noFont' }
  /** The document kept changing under the replacement */
  | { kind: 'busy' }

const MAX_LISTED_PAGES = 12

export function replaceStatusLines(status: ReplaceStatus, t: TFunc): string[] {
  if (status.kind === 'noFont') return [t('textInsertNoFont')]
  if (status.kind === 'busy') return [t('replaceBusy')]
  const { replaced, skipped, longPages } = status
  const pages =
    longPages.slice(0, MAX_LISTED_PAGES).join(', ') +
    (longPages.length > MAX_LISTED_PAGES ? ', …' : '')
  return [
    t('replaceDone', { count: replaced }),
    ...(skipped > 0 ? [t('replaceSkipped', { count: skipped })] : []),
    ...(longPages.length > 0 ? [t('replaceLong', { pages })] : []),
  ]
}

/** The second line of the search bar: new text, Replace, Replace All, and what they did */
export function ReplaceRow({
  inputRef,
  value,
  onChange,
  canReplace,
  busy,
  status,
  onReplace,
  onReplaceAll,
  onClose,
  t,
}: {
  inputRef: RefObject<HTMLInputElement | null>
  value: string
  onChange: (value: string) => void
  canReplace: boolean
  busy: boolean
  status: ReplaceStatus | null
  onReplace: () => void
  onReplaceAll: () => void
  onClose: () => void
  t: TFunc
}) {
  return (
    <div className="pdf-replace-row">
      <input
        ref={inputRef}
        className="pdf-search-input"
        placeholder={t('replacePlaceholder')}
        aria-label={t('replacePlaceholder')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') onReplace()
          else if (e.key === 'Escape') onClose()
        }}
      />
      <button
        type="button"
        className="pdf-replace-btn"
        disabled={!canReplace || busy}
        onClick={onReplace}
      >
        {t('replace')}
      </button>
      <button
        type="button"
        className="pdf-replace-btn"
        disabled={!canReplace || busy}
        onClick={onReplaceAll}
      >
        {t('replaceAll')}
      </button>
      <div className="pdf-replace-status" role="status">
        {busy
          ? t('replaceWorking')
          : status && replaceStatusLines(status, t).map((line) => <p key={line}>{line}</p>)}
      </div>
    </div>
  )
}
