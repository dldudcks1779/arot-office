import { useSyncExternalStore } from 'react'
import { Spinner } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { incomingOpeningName, subscribeIncomingOpening } from '../incoming'

/** Covers the home while a document another app sent opens, so the wait does not look like a failure. */
export function OpeningOverlay() {
  const { t } = useMobileLocale()
  const name = useSyncExternalStore(subscribeIncomingOpening, incomingOpeningName)
  if (name === null) return null
  const label = t('incomingOpening', { name })
  return (
    <div className="home-run-opening" role="status" data-testid="home-run-opening">
      <Spinner label={label} immediate />
      <p className="home-run-opening-text">{label}</p>
    </div>
  )
}
