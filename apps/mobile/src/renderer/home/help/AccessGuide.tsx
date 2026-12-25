import type { ReactNode } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import { IconCheck } from '../../components/MobileIcons'
import { Button, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import type { DeviceDocsControl } from './deviceDocs'
import './accessGuide.css'

export function AccessGuide({
  platform,
  folderAction,
  deviceDocs,
}: {
  readonly platform?: AppPlatform
  readonly folderAction?: ReactNode
  /** Whole-device documents (Android 11+); the row shows only where the device supports it. */
  readonly deviceDocs?: DeviceDocsControl
}) {
  const { t } = useMobileLocale()
  const cameraBody =
    platform === 'ios'
      ? 'homeAccessCameraIos'
      : platform === 'android'
        ? 'homeAccessCameraAndroid'
        : 'homeAccessCameraBody'
  const device = deviceDocs?.supported ? deviceDocs : null
  // the Folders tab's own name for the list, so the two always read the same
  const section = { section: t('homeDeviceDocsTitle') }

  return (
    <dl className="home-access-guide" data-testid="home-access-guide">
      <div>
        <dt>{t('homeAccessFiles')}</dt>
        <dd>{t(device ? 'homeAccessFilesBodyDevice' : 'homeAccessFilesBody')}</dd>
      </div>
      {device && (
        <div data-testid="home-access-device">
          <dt>{t('homeAccessDevice')}</dt>
          <dd>
            {t('homeAccessDeviceBody', section)}
            {!device.granted && <p>{t('homeAccessDeviceNote')}</p>}
            <div className="home-access-folder-action">
              {device.granted ? (
                <span className="home-access-granted" data-testid="home-access-device-granted">
                  <IconCheck size={iconPx('m')} aria-hidden="true" />
                  {t('homeAccessDeviceGranted')}
                </span>
              ) : (
                <Button
                  busy={device.busy}
                  onClick={device.allow}
                  data-testid="home-access-device-allow"
                >
                  {t('homeAccessDeviceAllow')}
                </Button>
              )}
            </div>
          </dd>
        </div>
      )}
      <div>
        <dt>{t('homeAccessFolders')}</dt>
        <dd>
          {device ? t('homeAccessFoldersBodyDevice', section) : t('homeAccessFoldersBody')}
          {folderAction && <div className="home-access-folder-action">{folderAction}</div>}
        </dd>
      </div>
      <div>
        <dt>{t('homeAccessCamera')}</dt>
        <dd>{t(cameraBody)}</dd>
      </div>
      <div>
        <dt>{t('homeAccessInternet')}</dt>
        <dd>
          {t('homeAccessInternetBody')}
          {platform === 'android' && <p>{t('homeAccessInternetAndroid')}</p>}
        </dd>
      </div>
    </dl>
  )
}
