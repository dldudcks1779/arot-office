import { useId, useState } from 'react'
import { useModalKeys } from './modal-keys'
import { documentPasswordText } from './document-password-strings'
import type { Lang } from '@genoffice/i18n'

export interface DocumentPasswordDialogProps {
  lang: Lang
  protected: boolean
  canRemove: boolean
  onClose: () => void
  onRequest: (password: string | null) => Promise<boolean>
}

export function DocumentPasswordDialog({
  lang,
  protected: protectedOnDisk,
  canRemove,
  onClose,
  onRequest,
}: DocumentPasswordDialogProps) {
  const labels = documentPasswordText(lang)
  const id = useId()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'mismatch' | 'failed' | null>(null)
  const dismiss = () => {
    if (!busy) onClose()
  }
  const modal = useModalKeys(dismiss, { restoreFocus: true })
  const apply = async (value: string | null) => {
    if (busy) return
    if (value !== null && value !== confirm) {
      setError('mismatch')
      return
    }
    setError(null)
    setBusy(true)
    try {
      if (await onRequest(value)) onClose()
      else setError('failed')
    } catch {
      setError('failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="gs-imgdlg-mask"
      ref={modal.ref}
      onKeyDown={modal.onKeyDown}
      tabIndex={-1}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <form
        className="gs-imgdlg gs-open-password-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        onSubmit={(event) => {
          event.preventDefault()
          if (password) void apply(password)
        }}
      >
        <div id={id} className="gs-imgdlg-title">
          {labels.title}
        </div>
        {protectedOnDisk && <div className="gs-imgdlg-dim">{labels.protected}</div>}
        <div className="gs-imgdlg-hint">{labels.hint}</div>
        <label className="gs-open-password-field">
          <span>{labels.title}</span>
          <input
            type="password"
            autoComplete="new-password"
            disabled={busy}
            maxLength={1024}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <label className="gs-open-password-field">
          <span>{labels.confirm}</span>
          <input
            type="password"
            autoComplete="new-password"
            disabled={busy}
            maxLength={1024}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </label>
        {error && (
          <div role="alert" className="gs-imgdlg-error">
            {labels[error]}
          </div>
        )}
        <div className="gs-imgdlg-actions">
          {canRemove && (
            <button
              className="gs-imgdlg-btn"
              type="button"
              disabled={busy}
              onClick={() => void apply(null)}
            >
              {labels.remove}
            </button>
          )}
          <button className="gs-imgdlg-btn" type="button" disabled={busy} onClick={dismiss}>
            {labels.cancel}
          </button>
          <button className="gs-imgdlg-btn primary" type="submit" disabled={busy || !password}>
            {labels.apply}
          </button>
        </div>
      </form>
    </div>
  )
}
