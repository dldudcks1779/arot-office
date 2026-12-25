/**
 * The icon beside the clock that says "recording" for as long as a recording
 * runs. Windows already has an icon of the app there (Quick Look), so there the
 * shell shows `trayEntry` on that one; Mac and Linux get one of their own.
 */
import { execFile } from 'node:child_process'
import { Menu, Tray, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import type { LiveRecording } from '../shared/ipc'
import { tm } from './i18n-main'

export interface TrayEntry {
  tooltip: string
  menu: MenuItemConstructorOptions[]
  open(): void
}

export function trayEntryOf(live: LiveRecording, open: () => void): TrayEntry {
  // A recorder that is silent for a while is still recording, as far as anyone knows.
  const going =
    live.status.state === 'recording' && (live.trouble === null || live.trouble === 'silent')
  const tooltip = tm(going ? 'trayRecording' : 'trayPaused')
  return {
    tooltip,
    open,
    menu: [
      { label: tooltip, enabled: false },
      { label: tm('trayOpen'), click: open },
    ],
  }
}

export class RecordingTray {
  private tray: Tray | null = null

  show(entry: TrayEntry | null, icon: () => NativeImage | null): void {
    if (process.platform === 'win32') return
    if (!entry) {
      this.tray?.destroy()
      this.tray = null
      return
    }
    if (!this.tray) {
      const picture = icon()
      if (!picture) return
      try {
        this.tray = new Tray(picture)
      } catch {
        // A desktop without a place for it: `canHideWindow` says so too.
        return
      }
    }
    this.tray.removeAllListeners('click')
    this.tray.on('click', entry.open)
    this.tray.setToolTip(entry.tooltip)
    this.tray.setContextMenu(Menu.buildFromTemplate(entry.menu))
  }
}

/**
 * Whether a window that is hidden can be brought back by an icon. Some Linux
 * desktops show none, and say so only by having nobody who collects them.
 */
export function canHideWindow(
  platform: NodeJS.Platform = process.platform,
  run: typeof execFile = execFile,
): Promise<boolean> {
  if (platform !== 'linux') return Promise.resolve(true)
  const args = ['call', '--session', '--dest', 'org.freedesktop.DBus']
  args.push('--object-path', '/org/freedesktop/DBus')
  args.push('--method', 'org.freedesktop.DBus.NameHasOwner', 'org.kde.StatusNotifierWatcher')
  return new Promise((resolve) => {
    run('gdbus', args, { timeout: 2_000 }, (error, said) =>
      resolve(!error && String(said).includes('true')),
    )
  })
}
