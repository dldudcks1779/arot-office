import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { showOpenDialogWithMemory } from '@genoffice/electron-utils'
import { onVideoAddonChanged, videoAddon } from '../../../video/src/main/video-main'
import { VIDEO_ADDON_CHANNELS } from '../../../video/src/shared/addon'

/**
 * Settings → Editors and AI: adding and deleting the video editor (decision
 * 0254). Only Home's own page asks; any other sender only hears where it stands.
 */
export function registerVideoAddonIpc(home: () => BrowserWindow | null): void {
  const fromHome = (event: IpcMainInvokeEvent): boolean => event.sender === home()?.webContents
  onVideoAddonChanged((state) => home()?.webContents.send(VIDEO_ADDON_CHANNELS.changed, state))

  ipcMain.handle(VIDEO_ADDON_CHANNELS.get, () => videoAddon().state())
  ipcMain.handle(VIDEO_ADDON_CHANNELS.add, (event) =>
    fromHome(event) ? videoAddon().add() : videoAddon().state(),
  )
  ipcMain.handle(VIDEO_ADDON_CHANNELS.addFile, async (event) => {
    if (!fromHome(event)) return videoAddon().state()
    const picked = await showOpenDialogWithMemory(dialog, home(), {
      properties: ['openFile'],
      filters: [{ name: 'ieum-video-*.tar.zst', extensions: ['zst'] }],
    })
    const file = picked.canceled ? undefined : picked.filePaths[0]
    return file ? videoAddon().addFromFile(file) : videoAddon().state()
  })
  ipcMain.handle(VIDEO_ADDON_CHANNELS.cancel, (event) => {
    if (fromHome(event)) videoAddon().cancel()
  })
  ipcMain.handle(VIDEO_ADDON_CHANNELS.remove, (event) =>
    fromHome(event) ? videoAddon().remove() : videoAddon().state(),
  )
}
