import type { ReactNode } from 'react'
import { DocTypeIcon, IconBack } from '../../components/MobileIcons'
import { IconButton, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { useViewportLayout } from '../../shell/useViewportLayout'

/**
 * The screens before there is a note to work on: only the way back and a title. Back leaves the
 * screen and never ends a recording.
 */
export function VoiceFrame({
  title,
  state,
  live = false,
  beside,
  onBack,
  foot,
  children,
}: {
  readonly title: string
  readonly state?: string
  /** sound is being recorded */
  readonly live?: boolean
  /** After the title, which then stands without a picture: what a recording shows all the time. */
  readonly beside?: ReactNode
  readonly onBack: () => void
  readonly foot?: ReactNode
  readonly children: ReactNode
}) {
  const { t } = useMobileLocale()
  const { isTablet } = useViewportLayout()
  useBackLayer(true, onBack)
  return (
    <div
      className={isTablet ? 'mobile-shell mobile-shell-tablet' : 'mobile-shell mobile-shell-phone'}
    >
      <header
        className={`mobile-editor-header${beside ? ' voice-recording-head' : ''}`}
        data-testid="voice-header"
      >
        <IconButton
          label={t('back')}
          icon={<IconBack size={iconPx('m')} />}
          onClick={onBack}
          data-testid="voice-back"
        />
        <div className="mobile-header-title-wrap">
          {!beside && <DocTypeIcon format="voicenote" size={20} />}
          <div className="mobile-header-title-stack">
            <h1 className={beside ? 'voice-title voice-num' : 'mobile-header-title'}>{title}</h1>
            {state && (
              <span className="voice-state" data-live={live || undefined} role="status">
                {state}
              </span>
            )}
          </div>
        </div>
        {beside}
      </header>
      <main className="voice-body">
        <div className={`voice-column${beside ? ' voice-column-full' : ''}`}>{children}</div>
      </main>
      {foot && (
        <footer className="voice-foot">
          <div className="voice-foot-row">{foot}</div>
        </footer>
      )}
    </div>
  )
}
