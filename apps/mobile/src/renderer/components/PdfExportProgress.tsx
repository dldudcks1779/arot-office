import { useEffect, useRef } from 'react'
import { LinearProgress } from '../ds'
import { useMobileLocale } from '../i18n'
import { useBackLayer } from '../shell/backStack'
import './pdfExport.css'

export interface PdfExportProgressProps {
  /** Pages done, once the maker has told a total. */
  readonly done?: number
  readonly total?: number
}

// Back is swallowed while the PDF is made: there is nothing to cancel.
const ignoreBack = () => {}

/**
 * Covers the whole screen while a PDF is made for export or print: the document, the document
 * switch and the AI panel cannot be reached, and Back does nothing. It has no cancel button.
 */
export function PdfExportProgress({ done, total }: PdfExportProgressProps) {
  const { t } = useMobileLocale()
  const ref = useRef<HTMLDivElement | null>(null)
  useBackLayer(true, ignoreBack)

  useEffect(() => {
    const focused = document.activeElement
    if (focused instanceof HTMLElement) focused.blur()
    ref.current?.focus()
  }, [])

  const known = typeof total === 'number' && total > 0 && typeof done === 'number'
  const text = known
    ? t('homePdfMakingPages', { done: Math.min(done, total), total })
    : t('homePdfMaking')
  return (
    <div
      ref={ref}
      className="mobile-pdf-export-progress"
      role="dialog"
      aria-modal="true"
      aria-label={text}
      tabIndex={-1}
      data-testid="pdf-export-progress"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mobile-pdf-export-progress-card">
        <p className="mobile-pdf-export-progress-text" role="status" aria-live="polite">
          {text}
        </p>
        <LinearProgress label={text} value={known ? done / total : undefined} />
      </div>
    </div>
  )
}
