import { app, ipcMain, shell } from 'electron'
import { readAppSettings, writeAppSetting } from './app-settings'
import {
  isMobileStoreId,
  MOBILE_STORE_CHANNELS,
  MOBILE_STORE_NOTICE_KEY,
  MOBILE_STORE_URLS,
  mobileStoreState,
  type MobileStoreState,
} from '../shared/mobile-store'

interface MobileStoreDeps {
  settingsPath: () => string
  lang: () => string
}

/** Home card and Settings → About row for the phone app (decisions 0231, 0256) */
export function registerMobileStoreIpc(deps: MobileStoreDeps): void {
  const read = (): MobileStoreState =>
    mobileStoreState(
      app.getLocaleCountryCode(),
      deps.lang(),
      readAppSettings(deps.settingsPath())[MOBILE_STORE_NOTICE_KEY],
    )
  const markSeen = () => writeAppSetting(deps.settingsPath(), MOBILE_STORE_NOTICE_KEY, true)

  ipcMain.handle(MOBILE_STORE_CHANNELS.get, () => read())
  ipcMain.handle(MOBILE_STORE_CHANNELS.dismiss, () => markSeen())
  ipcMain.handle(MOBILE_STORE_CHANNELS.open, (_event, store: unknown) => {
    if (!isMobileStoreId(store)) return
    markSeen()
    shell.openExternal(MOBILE_STORE_URLS[store]).catch(() => {
      // no browser handler available; the QR code beside the button still works
    })
  })
}
