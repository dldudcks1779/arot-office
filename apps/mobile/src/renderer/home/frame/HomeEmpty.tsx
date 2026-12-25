import { HomeFramePlusIcon } from '../../components/icons/home'
import { IconFileText, IconFolderOpen } from '../../components/MobileIcons'
import { Button, EmptyState, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'

export interface HomeEmptyProps {
  readonly onOpenFile: () => void
  /** [Create new]: opens the create sheet. */
  readonly onCreate: () => void
}

/** The recent tab with nothing opened yet (spec 3.3): one line and two ways to start. */
export function HomeEmpty({ onOpenFile, onCreate }: HomeEmptyProps) {
  const { t } = useMobileLocale()
  return (
    <EmptyState
      testId="home-empty"
      plain
      icon={<IconFileText size={iconPx('xl')} />}
      title={t('homeEmptyText')}
      action={
        <Button
          variant="primary"
          icon={<IconFolderOpen size={iconPx('m')} />}
          data-testid="home-empty-open"
          onClick={onOpenFile}
        >
          {t('openFile')}
        </Button>
      }
      secondaryAction={
        <Button
          icon={<HomeFramePlusIcon size={iconPx('m')} />}
          data-testid="home-empty-create"
          aria-haspopup="dialog"
          onClick={onCreate}
        >
          {t('homeEmptyCreate')}
        </Button>
      }
    />
  )
}
