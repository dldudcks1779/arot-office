// Owner: track T6 (help: how-to articles, replay first run; feedback; about: what's new, new version).
import { useCallback, useState } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import { SetFeedbackIcon } from '../../components/icons/settings'
import { IconChevronRight, IeumAppIcon } from '../../components/MobileIcons'
import { Sheet } from '../../components/Sheet'
import { iconPx, ListRow, SettingsGroup } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { HELP_ARTICLES, type HelpArticle } from '../../home/help/articles'
import { AccessGuide } from '../../home/help/AccessGuide'
import { useDeviceDocsAccess } from '../../home/help/deviceDocs'
import { FeedbackDialog } from '../../home/help/FeedbackDialog'
import { HelpArticleSheet } from '../../home/help/HelpArticleSheet'
import { openPrivacyPolicy, useAppInfo } from '../../home/help/feedback'
import { latestWhatsNewEntry, WHATS_NEW_ENTRIES } from '../../home/help/whatsNew'
import { WhatsNewSheet } from '../../home/help/WhatsNewSheet'
import { useHomeRuntime } from '../../home/homeRuntime'
import type { HomeHost } from '../../home/homeHost'
import { checkAppUpdateNow } from '../../home/appUpdate'
import { updateHomePrefs } from '../../home/prefsStore'
import { UpdateNoticeRow } from './UpdateNoticeRow'
import './homeSettings.css'

/** Shown until the backend tells the real version (and in tests). */
const FALLBACK_VERSION = '0.1.0'

export interface GuideSectionProps {
  /** Closes the settings screen (the same way as its back button). */
  readonly onClose: () => void
}

/** How to use the app: the short articles, what the app may reach, the first guide again. */
export function GuideSection({ onClose }: GuideSectionProps) {
  const { t } = useMobileLocale()
  const runtime = useHomeRuntime()
  const info = useAppInfo(runtime?.client ?? null)
  const [article, setArticle] = useState<HelpArticle | null>(null)
  const [accessOpen, setAccessOpen] = useState(false)

  const closeArticle = useCallback(() => setArticle(null), [])
  const closeAccess = useCallback(() => setAccessOpen(false), [])

  // The app layer shows the first run as soon as the home is visible again (spec 3.13).
  const replayFirstRun = async () => {
    try {
      await updateHomePrefs({ firstRunDone: false })
    } catch {
      runtime?.showToast({ message: t('homeHelpReplayFailed'), tone: 'error' })
      return
    }
    onClose()
  }

  return (
    <>
      <SettingsGroup title={t('homeSetGuideTitle')} titleHidden testId="settings-help-section">
        {HELP_ARTICLES.map((item) => (
          <ListRow
            key={item.id}
            variant="settings"
            title={t(item.titleKey)}
            trailing={<Chevron />}
            onPress={() => setArticle(item)}
            testId={`home-help-article-${item.id}`}
          />
        ))}
        <ListRow
          variant="settings"
          title={t('homeHelpAccessTitle')}
          trailing={<Chevron />}
          onPress={() => setAccessOpen(true)}
          hasPopup="dialog"
          testId="home-help-access"
        />
        <ListRow
          variant="settings"
          title={t('homeHelpReplay')}
          onPress={() => void replayFirstRun()}
          testId="home-help-replay"
        />
      </SettingsGroup>

      <HelpArticleSheet article={article} onClose={closeArticle} />
      <Sheet
        open={accessOpen}
        title={t('homeHelpAccessTitle')}
        closeLabel={t('homeHelpClose')}
        onClose={closeAccess}
        testId="home-help-access-sheet"
      >
        <HelpAccessGuide runtime={runtime} platform={info?.platform} />
      </Sheet>
    </>
  )
}

/** [Send feedback], a row of the settings' first page with its dialog. */
export function FeedbackRow() {
  const { t } = useMobileLocale()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <ListRow
        variant="settings"
        leading={<SetFeedbackIcon size={iconPx('m')} />}
        title={t('homeHelpFeedback')}
        trailing={<Chevron />}
        onPress={() => setOpen(true)}
        hasPopup="dialog"
        testId="home-help-feedback"
      />
      <FeedbackDialog open={open} onClose={close} />
    </>
  )
}

/** The app itself: its version, new versions, what changed, the privacy policy. */
export function AboutSection() {
  const { t, lang } = useMobileLocale()
  const runtime = useHomeRuntime()
  const info = useAppInfo(runtime?.client ?? null)
  const [whatsNewOpen, setWhatsNewOpen] = useState(false)
  const closeWhatsNew = useCallback(() => setWhatsNewOpen(false), [])

  const openPrivacy = async () => {
    if (!runtime?.client) return
    try {
      await openPrivacyPolicy(runtime.client, lang)
    } catch {
      runtime.showToast({ message: t('homeHelpFeedbackOpenFailed'), tone: 'error' })
    }
  }

  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const checkUpdate = async () => {
    if (!runtime?.client || checkingUpdate) return
    setCheckingUpdate(true)
    try {
      await checkAppUpdateNow(runtime.client, t, runtime.showToast)
    } finally {
      setCheckingUpdate(false)
    }
  }

  const latest = latestWhatsNewEntry(info?.version ?? null, WHATS_NEW_ENTRIES)

  return (
    <>
      <div className="mobile-about-head">
        <IeumAppIcon size={iconPx('xl')} />
        <span className="mobile-about-name">{t('appTitle')}</span>
        <span className="mobile-about-ver">v{info?.version ?? FALLBACK_VERSION}</span>
      </div>
      <SettingsGroup title={t('homeSetAboutTitle')} titleHidden testId="settings-about-section">
        <ListRow
          variant="settings"
          title={t('homeUpdateCheck')}
          onPress={() => void checkUpdate()}
          disabled={checkingUpdate || !runtime?.client}
          testId="home-help-update-check"
        />
        <UpdateNoticeRow />
        <ListRow
          variant="settings"
          title={t('homeHelpWhatsNew')}
          trailing={<Chevron />}
          onPress={() => setWhatsNewOpen(true)}
          hasPopup="dialog"
          testId="home-help-whats-new"
        />
        <ListRow
          variant="settings"
          title={t('homeHelpPrivacy')}
          trailing={<Chevron />}
          onPress={() => void openPrivacy()}
          testId="home-help-privacy"
        />
      </SettingsGroup>
      <WhatsNewSheet open={whatsNewOpen} entries={latest ? [latest] : []} onClose={closeWhatsNew} />
    </>
  )
}

function Chevron() {
  return <IconChevronRight size={iconPx('m')} className="mobile-chevron" />
}

/** The access guide of Help, with the whole-device documents action where the device has it. */
function HelpAccessGuide({
  runtime,
  platform,
}: {
  readonly runtime: HomeHost | null
  readonly platform?: AppPlatform
}) {
  const { t } = useMobileLocale()
  const deviceDocs = useDeviceDocsAccess(runtime?.client ?? null, {
    onGranted: () => void runtime?.refreshHome(),
    onError: () => runtime?.showToast({ message: t('homeSetFailed'), tone: 'error' }),
  })
  return <AccessGuide platform={platform} deviceDocs={deviceDocs} />
}
