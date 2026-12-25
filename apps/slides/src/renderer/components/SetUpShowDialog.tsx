/**
 * Set Up Slide Show — how the show advances (manually, by saved timings, or every N seconds)
 * and whether it loops until Esc. The choice is kept by App for this editor session and is
 * never written into the file.
 */
import React, { useState } from 'react'
import { useModalDialog } from './modal-dialog'
import { useI18n } from '../i18n/locale'
import {
  parseIntervalSec,
  SHOW_INTERVAL_MAX_SEC,
  SHOW_INTERVAL_MIN_SEC,
  type ShowAdvanceMode,
  type ShowSetup,
} from '../show-auto-advance'

/** Dialog state → the setup to apply, or null while the seconds field is not valid */
export function setupFromDialog(
  advance: ShowAdvanceMode,
  secondsText: string,
  loop: boolean,
  previous: ShowSetup,
): ShowSetup | null {
  const sec = parseIntervalSec(secondsText)
  if (advance === 'interval' && sec == null) return null
  // Outside the interval mode an unfinished seconds field keeps the last good value
  return { advance, intervalSec: sec ?? previous.intervalSec, loop }
}

export function SetUpShowDialog({
  initial,
  onApply,
  onClose,
}: {
  initial: ShowSetup
  onApply: (setup: ShowSetup) => void
  onClose: () => void
}) {
  const { titleId, dialogProps } = useModalDialog(onClose)
  const { t } = useI18n()
  const [advance, setAdvance] = useState<ShowAdvanceMode>(initial.advance)
  const [secondsText, setSecondsText] = useState(String(initial.intervalSec))
  const [loop, setLoop] = useState(initial.loop)
  const result = setupFromDialog(advance, secondsText, loop, initial)
  const secondsBad = advance === 'interval' && result == null

  const apply = () => {
    if (result) onApply(result)
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId}>{t('ribbonSetUpShow')}</h2>
        <div className="sus-options" role="radiogroup" aria-label={t('ribbonDlgShowAdvance')}>
          <div className="sus-legend">{t('ribbonDlgShowAdvance')}</div>
          <label className="dlg-radio">
            <input
              type="radio"
              name="sus-advance"
              checked={advance === 'manual'}
              onChange={() => setAdvance('manual')}
            />
            {t('ribbonDlgShowManual')}
          </label>
          <label className="dlg-radio">
            <input
              type="radio"
              name="sus-advance"
              checked={advance === 'timings'}
              onChange={() => setAdvance('timings')}
            />
            {t('ribbonDlgShowTimings')}
          </label>
          {advance === 'timings' && (
            <p className="modal-note sus-indent">{t('ribbonDlgShowTimingsNote')}</p>
          )}
          <label className="dlg-radio">
            <input
              type="radio"
              name="sus-advance"
              checked={advance === 'interval'}
              onChange={() => setAdvance('interval')}
            />
            {t('ribbonDlgShowEvery')}
          </label>
          {advance === 'interval' && (
            <div className="sus-indent">
              <label className="sus-seconds">
                {t('ribbonDlgShowSeconds', {
                  min: SHOW_INTERVAL_MIN_SEC,
                  max: SHOW_INTERVAL_MAX_SEC,
                })}
                <input
                  type="number"
                  min={SHOW_INTERVAL_MIN_SEC}
                  max={SHOW_INTERVAL_MAX_SEC}
                  step={1}
                  value={secondsText}
                  autoFocus
                  aria-invalid={secondsBad}
                  onChange={(e) => setSecondsText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && apply()}
                />
              </label>
            </div>
          )}
        </div>
        <label className="dlg-check">
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
          {t('ribbonDlgShowLoop')}
        </label>
        <p className="modal-note sus-session">{t('ribbonDlgShowSessionNote')}</p>
        <div className="modal-actions">
          <button onClick={onClose}>{t('ribbonCancel')}</button>
          <button className="primary" disabled={!result} onClick={apply}>
            {t('ribbonOk')}
          </button>
        </div>
      </div>
    </div>
  )
}
