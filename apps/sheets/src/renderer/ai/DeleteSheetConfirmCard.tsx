import React, { useEffect, useId, useRef } from 'react'
import type { Lang } from '@genoffice/i18n'
import { tFor, useI18n } from '../i18n/locale'
import type { DeleteSheetConfirmRequest } from './sheet-delete-guard'

export interface DeleteSheetConfirmCardProps {
  readonly request: DeleteSheetConfirmRequest
  readonly onResolve: (approved: boolean) => void
  /** Optional explicit UI language (falls back to LocaleContext) */
  readonly lang?: Lang | undefined
}

const CARD_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  margin: '8px 0',
  padding: '12px 14px',
  border: '1px solid var(--border-strong)',
  borderRadius: '10px',
  background: 'var(--ai-card-bg)',
  color: 'var(--text)',
  fontSize: '12px',
  lineHeight: 1.45,
  whiteSpace: 'normal',
}

const TITLE_STYLE: React.CSSProperties = {
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--text-primary)',
  overflowWrap: 'anywhere',
}

const BODY_STYLE: React.CSSProperties = {
  margin: 0,
  color: 'var(--text-primary)',
  overflowWrap: 'anywhere',
}

const ACTIONS_STYLE: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '8px',
  marginTop: '2px',
}

const APPROVE_BTN_STYLE: React.CSSProperties = {
  padding: '4px 12px',
  border: '1px solid var(--danger-border)',
  borderRadius: 'var(--radius-6)',
  background: 'var(--danger-bg)',
  color: 'var(--danger)',
  fontFamily: 'inherit',
  fontSize: '12px',
  fontWeight: 600,
  lineHeight: '18px',
  cursor: 'pointer',
}

const CANCEL_BTN_STYLE: React.CSSProperties = {
  padding: '4px 12px',
  border: '1px solid var(--border-strong)',
  borderRadius: 'var(--radius-6)',
  background: 'var(--surface)',
  color: 'var(--text)',
  fontFamily: 'inherit',
  fontSize: '12px',
  fontWeight: 500,
  lineHeight: '18px',
  cursor: 'pointer',
}

/**
 * Inline confirmation card shown before AI deletes one or more non-empty sheets.
 * Independent of `ask_questions`: focus defaults to Cancel and Escape cancels.
 */
export function DeleteSheetConfirmCard({
  request,
  onResolve,
  lang: givenLang,
}: DeleteSheetConfirmCardProps): React.JSX.Element {
  const { lang: contextLang } = useI18n()
  const lang = givenLang ?? contextLang
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  const names = request.targets.map((target) => target.sheetName).join(', ')
  const cells = request.targets.reduce((sum, target) => sum + target.cellCount, 0)
  const visuals = request.targets.reduce((sum, target) => sum + target.visualCount, 0)

  return (
    <section
      className="ai-delete-sheet-card"
      data-testid="ai-delete-sheet-confirm-card"
      role="group"
      aria-labelledby={titleId}
      style={CARD_STYLE}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        onResolve(false)
      }}
    >
      <div className="ai-delete-sheet-card-title" id={titleId} dir="auto" style={TITLE_STYLE}>
        {tFor(lang, 'aiDeleteSheetConfirmTitle')}
      </div>
      <p className="ai-delete-sheet-card-body" dir="auto" style={BODY_STYLE}>
        {tFor(lang, 'aiDeleteSheetConfirmBody', { names, cells, visuals })}
      </p>
      <div className="ai-delete-sheet-card-actions" style={ACTIONS_STYLE}>
        <button
          type="button"
          className="ai-delete-sheet-card-approve"
          data-action="approve"
          style={APPROVE_BTN_STYLE}
          onClick={() => onResolve(true)}
        >
          {tFor(lang, 'aiDeleteSheetConfirmApprove')}
        </button>
        <button
          ref={cancelRef}
          type="button"
          className="ai-delete-sheet-card-cancel"
          data-action="cancel"
          style={CANCEL_BTN_STYLE}
          onClick={() => onResolve(false)}
        >
          {tFor(lang, 'aiDeleteSheetConfirmCancel')}
        </button>
      </div>
    </section>
  )
}
