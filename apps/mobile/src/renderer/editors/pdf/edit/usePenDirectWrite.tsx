// The edit frame's side of writing with a pen from view mode (spec S4, penDirectWrite.ts): which
// tool the pen starts, when a certificate-signed file keeps the pen out, and the first-time hint
// "a pen writes at once, a finger scrolls and zooms" (mockup 14). The hint shows once per device,
// only in view mode of a writable document on a device that has seen a pen, and only while no
// other notice, tip or sheet is on screen (one notice at a time); [Got it] or the first stroke
// written from view mode puts it away for good.
import './penDirect.css'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import { iconPx } from '../../../ds'
import type { MobileStringKey } from '../../../i18n/strings'
import { IconInkFountain } from '../features/ink/icons'
import { useInkEngine } from '../features/ink/layer'
import type { PdfInkState } from '../features/ink/types'
import type { PdfOpenedDocument } from '../view'
import type { PdfEditSession } from './editSession'
import { createPenDirectWriter, type PenDirectTool, type PenDirectWriter } from './penDirectWrite'
import { hasIntactSignature } from './signatureRisk'
import type { PdfToolId } from './types'

/** localStorage key: the view-mode pen hint was put away (device only). */
export const PEN_DIRECT_HINT_KEY = 'ieum.mobile.pdf.penDirectHint'

/** Anything else that speaks to the user now; the hint waits for it to go. */
const OTHER_NOTICES = [
  '[data-testid="mobile-toast"]',
  '[data-testid="home-run-tip"]',
  '[data-testid="editor-notice-banner"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
].join(', ')

function hintPutAway(): boolean {
  try {
    return window.localStorage.getItem(PEN_DIRECT_HINT_KEY) !== null
  } catch {
    return true
  }
}

function putHintAway(): void {
  try {
    window.localStorage.setItem(PEN_DIRECT_HINT_KEY, '1')
  } catch {
    // a device without storage shows the hint again next time
  }
}

const signedModels = new WeakMap<PdfOpenedDocument, boolean>()
/** Whether a certificate signature of the file still holds (read once per document model). */
function signedFile(model: PdfOpenedDocument): boolean {
  let signed = signedModels.get(model)
  if (signed === undefined) {
    signed = hasIntactSignature(model.originalBytes)
    signedModels.set(model, signed)
  }
  return signed
}

/** The writing tool a pen starts from view mode: the last one used, else the pen (spec S4). */
export function penDirectTool(lastTool: PdfInkState['lastTool']): PenDirectTool {
  return lastTool === 'handHighlighter' || lastTool === 'highlighter' ? lastTool : 'pen'
}

export interface PenDirectInput {
  readonly session: PdfEditSession
  readonly model: PdfOpenedDocument
  readonly mode: DocumentMode
  readonly canEdit: boolean
  readonly t: (key: MobileStringKey) => string
  readonly enterEdit: () => void
  readonly ink: PdfInkState
  readonly setActiveTool: (tool: PdfToolId | null) => void
}

export interface PenDirectChrome {
  /** The viewer's pen handler (view mode only). */
  readonly writer: PenDirectWriter
  /** The first-time hint, drawn in the stage. */
  readonly hint: ReactNode
}

export function usePenDirectWrite(input: PenDirectInput): PenDirectChrome {
  const latest = useRef(input)
  useLayoutEffect(() => {
    latest.current = input
  })
  const [putAway, setPutAway] = useState(hintPutAway)
  const signedNoticed = useRef(false)

  const [writer] = useState(() =>
    createPenDirectWriter({
      verdict(pageIndex) {
        const { mode, canEdit, model, session } = latest.current
        if (mode !== 'view' || !canEdit) return 'off'
        if (signedFile(model)) return 'signed'
        // a page marked for deletion takes no new drawings
        return session.store.getSnapshot().deleted.has(pageIndex) ? 'off' : 'write'
      },
      signedNotice() {
        if (signedNoticed.current) return
        signedNoticed.current = true
        const { session, t } = latest.current
        session.services.showToast(t('pdfInkDirectSigned'))
      },
      startWriting() {
        const { enterEdit, setActiveTool, ink } = latest.current
        const tool = penDirectTool(ink.lastTool)
        // a pen from view mode writes strokes: a shape left picked would take the first one
        ink.setShape(null)
        enterEdit()
        setActiveTool(tool)
        return tool
      },
      startForm() {
        const { enterEdit, setActiveTool } = latest.current
        enterEdit()
        setActiveTool(null)
      },
      wrote() {
        putHintAway()
        setPutAway(true)
      },
    }),
  )
  useEffect(() => () => writer.dispose(), [writer])
  // every render may be the one that drew edit mode's page surfaces
  useEffect(() => {
    writer.flush()
  })

  const { mode, canEdit, model, ink, t } = input
  const penWrites = mode === 'view' && canEdit && ink.penPrefs.penSeen
  // the pen's first stroke should not wait for the handwriting engine
  useInkEngine(penWrites)

  const wanted = penWrites && !putAway && !signedFile(model)
  const [clear, setClear] = useState(false)
  useEffect(() => {
    if (!wanted || typeof document === 'undefined') return
    const check = () => setClear(document.querySelector(OTHER_NOTICES) === null)
    check()
    if (typeof MutationObserver !== 'function') return
    const observer = new MutationObserver(check)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [wanted])

  const hint =
    wanted && clear ? (
      <div className="m-pdf-pen-hint" role="status" data-testid="pdf-pen-direct-hint">
        <IconInkFountain size={iconPx('m')} />
        <span className="m-pdf-pen-hint-text">{t('pdfInkDirectHint')}</span>
        <button
          type="button"
          className="m-pdf-pen-hint-ok"
          data-testid="pdf-pen-direct-hint-ok"
          onClick={() => {
            putHintAway()
            setPutAway(true)
          }}
        >
          {t('pdfInkDirectHintOk')}
        </button>
      </div>
    ) : null

  return { writer, hint }
}
