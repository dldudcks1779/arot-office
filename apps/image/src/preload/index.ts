/** Preload bridge of the image editor: `window.imageApi` and the shared shell bridges. */
import { contextBridge, ipcRenderer } from 'electron'
import { SPLIT_PANE_BRIDGE_KEY, splitPaneBridge } from '@genoffice/electron-utils/split-pane-bridge'
import { createPrintLayoutBridge } from '@genoffice/electron-utils/print-layout-bridge'
import { installDropOpenBridge } from '@genoffice/electron-utils/drop-open'
import { APP_CHANNELS, IMAGE_CHANNELS, type ImageApi } from '../shared/ipc'
import { ai, exposeSharedAiBridges, subscription } from './ai'
import { listen } from './listen'

const api: ImageApi = {
  load: () => ipcRenderer.invoke(IMAGE_CHANNELS.load),
  step: (by) => ipcRenderer.invoke(IMAGE_CHANNELS.step, by),
  neighbors: () => ipcRenderer.invoke(IMAGE_CHANNELS.neighbors),
  saveTarget: (request) => ipcRenderer.invoke(IMAGE_CHANNELS.saveTarget, request),
  save: (token, bytes) => ipcRenderer.invoke(IMAGE_CHANNELS.save, token, bytes),
  setDirty: (dirty) => ipcRenderer.send(IMAGE_CHANNELS.dirtyChanged, dirty),
  onSaveRequest: (handler) => listen(IMAGE_CHANNELS.saveRequest, handler),
  sendSaveRequestAck: (ok) => ipcRenderer.send(IMAGE_CHANNELS.saveRequestAck, ok),
  onFileRenamed: (handler) => listen(IMAGE_CHANNELS.fileRenamed, handler),
  onMenuCommand: (handler) => listen(IMAGE_CHANNELS.menuCommand, handler),
  copyImage: (png) => ipcRenderer.invoke(IMAGE_CHANNELS.copyImage, png),
  openClipboard: () => ipcRenderer.invoke(IMAGE_CHANNELS.openClipboard),
  openNew: (png) => ipcRenderer.invoke(IMAGE_CHANNELS.openNew, png),
  confirmFlatten: () => ipcRenderer.invoke(IMAGE_CHANNELS.confirmFlatten),
  showInFolder: () => ipcRenderer.send(IMAGE_CHANNELS.showInFolder),
  writeRecoveryCopy: (png) => ipcRenderer.invoke(IMAGE_CHANNELS.recoveryCopy, png),
  onRecoveryCopyNow: (handler) => listen(IMAGE_CHANNELS.recoveryCopyNow, handler),
  sendRecoveryCopyNowDone: () => ipcRenderer.send(IMAGE_CHANNELS.recoveryCopyNowDone),
  getLanguage: () => ipcRenderer.invoke(APP_CHANNELS.getLanguage),
  onLanguageChanged: (handler) => listen(APP_CHANNELS.languageChanged, handler),
  getTheme: () => ipcRenderer.invoke(APP_CHANNELS.getTheme),
  onThemeChanged: (handler) => listen(APP_CHANNELS.themeChanged, handler),
  print: {
    plain: (job) => ipcRenderer.invoke(IMAGE_CHANNELS.print, job),
    layout: createPrintLayoutBridge(ipcRenderer, 'image'),
  },
  photos: {
    current: () => ipcRenderer.invoke(IMAGE_CHANNELS.photosCurrent),
    pick: (from) => ipcRenderer.invoke(IMAGE_CHANNELS.photosPick, from),
    read: (id) => ipcRenderer.invoke(IMAGE_CHANNELS.photosRead, id),
    startSaving: (kind) => ipcRenderer.invoke(IMAGE_CHANNELS.photosStartSaving, kind),
    write: (photo) => ipcRenderer.invoke(IMAGE_CHANNELS.photosWrite, photo),
    openSaved: () => ipcRenderer.send(IMAGE_CHANNELS.photosOpenSaved),
  },
  ai,
  subscription,
}

contextBridge.exposeInMainWorld('imageApi', api)
contextBridge.exposeInMainWorld(SPLIT_PANE_BRIDGE_KEY, splitPaneBridge(ipcRenderer))
exposeSharedAiBridges()
installDropOpenBridge({ pictures: true })
