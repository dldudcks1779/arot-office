/**
 * Lazy entry wrapper for PDF editor "Scan to insert" mode.
 *
 * Ensures the scan UI bundle and shared full-screen flow styles load only when the user
 * invokes "Scan to insert" inside the PDF page organizer.
 */
import '../pdfTools.css'
import { createElement, lazy, Suspense } from 'react'
import type { ScanInsertFlowProps } from './scanInsertTypes'

export type { ScanInsertFlowProps, ScanInsertReadyPayload } from './scanInsertTypes'

const LazyScanFlow = lazy(() => import('./ScanFlow'))

export function ScanInsertFlow({ host, onClose, onInsertReady }: ScanInsertFlowProps) {
  return createElement(
    Suspense,
    {
      fallback: createElement('div', {
        className: 'pdf-tools-flow scan-flow',
        'aria-busy': 'true',
        'data-testid': 'scan-flow-loading',
      }),
    },
    createElement(LazyScanFlow, {
      host,
      onClose,
      mode: 'insert',
      onInsertReady,
    }),
  )
}
