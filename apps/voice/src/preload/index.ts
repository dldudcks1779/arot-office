/** Preload bridge of voice notes: `window.voiceApi` and the shared shell bridges. */
import { contextBridge, ipcRenderer } from 'electron'
import { installDropOpenBridge } from '@genoffice/electron-utils/drop-open'
import { SPLIT_PANE_BRIDGE_KEY, splitPaneBridge } from '@genoffice/electron-utils/split-pane-bridge'
import { aiBridge, exposeSharedAiBridges, subscription } from '../../../image/src/preload/ai'
import { AI_CHANNELS } from '../shared/ai-api'
import { APP_CHANNELS, VOICE_CHANNELS, type VoiceApi } from '../shared/ipc'
import { listen } from './listen'

const api: VoiceApi = {
  load: () => ipcRenderer.invoke(VOICE_CHANNELS.load),
  onReload: (handler) => listen(VOICE_CHANNELS.reload, handler),
  goToOpenTab: () => ipcRenderer.send(VOICE_CHANNELS.goToOpenTab),

  startMeter: (microphone) => ipcRenderer.invoke(VOICE_CHANNELS.meterStart, microphone),
  chooseMicrophone: (microphone) => ipcRenderer.send(VOICE_CHANNELS.meterChoose, microphone),
  stopMeter: () => ipcRenderer.send(VOICE_CHANNELS.meterStop),
  onMeter: (handler) => listen(VOICE_CHANNELS.meter, handler),
  openMicrophoneSettings: () => ipcRenderer.send(VOICE_CHANNELS.microphoneSettings),
  freeSpace: () => ipcRenderer.invoke(VOICE_CHANNELS.freeSpace),

  record: (order) => ipcRenderer.invoke(VOICE_CHANNELS.record, order),
  recordMore: (order) => ipcRenderer.invoke(VOICE_CHANNELS.recordMore, order),
  openSound: (order) => ipcRenderer.invoke(VOICE_CHANNELS.openSound, order),
  cancelOpenSound: () => ipcRenderer.send(VOICE_CHANNELS.openSoundCancel),
  onOpeningSound: (handler) => listen(VOICE_CHANNELS.openingSound, handler),
  command: (command) => ipcRenderer.invoke(VOICE_CHANNELS.command, command),
  onStatus: (handler) => listen(VOICE_CHANNELS.status, handler),
  addItem: (item) => ipcRenderer.invoke(VOICE_CHANNELS.addItem, item),
  editItem: (id, text) => ipcRenderer.invoke(VOICE_CHANNELS.editItem, id, text),
  removeItem: (id) => ipcRenderer.invoke(VOICE_CHANNELS.removeItem, id),
  onItems: (handler) => listen(VOICE_CHANNELS.items, handler),

  keepForLater: () => ipcRenderer.invoke(VOICE_CHANNELS.keepForLater),
  discardRecording: () => ipcRenderer.invoke(VOICE_CHANNELS.discardRecording),
  save: (request) => ipcRenderer.invoke(VOICE_CHANNELS.save, request),
  onSaveRequest: (handler) => listen(VOICE_CHANNELS.saveRequest, handler),
  sendSaveRequestAck: (ok) => ipcRenderer.send(VOICE_CHANNELS.saveRequestAck, ok),
  writeDraft: (note) => ipcRenderer.invoke(VOICE_CHANNELS.draft, note),
  onDraftNow: (handler) => listen(VOICE_CHANNELS.draftNow, handler),
  sendDraftNowDone: () => ipcRenderer.send(VOICE_CHANNELS.draftNowDone),
  setDirty: (dirty) => ipcRenderer.send(VOICE_CHANNELS.dirtyChanged, dirty),
  onFileRenamed: (handler) => listen(VOICE_CHANNELS.fileRenamed, handler),
  onMenuCommand: (handler) => listen(VOICE_CHANNELS.menuCommand, handler),
  deleteSound: () => ipcRenderer.invoke(VOICE_CHANNELS.deleteSound),
  makeDocument: (document) => ipcRenderer.invoke(VOICE_CHANNELS.makeDocument, document),
  makeCopy: (copy) => ipcRenderer.invoke(VOICE_CHANNELS.makeCopy, copy),

  goOnHearing: () => ipcRenderer.invoke(VOICE_CHANNELS.hearGoOn),
  stopHearing: () => ipcRenderer.invoke(VOICE_CHANNELS.hearStop),
  hearAgain: (language) => ipcRenderer.invoke(VOICE_CHANNELS.hearAgain, language),
  onHearing: (handler) => listen(VOICE_CHANNELS.hearing, handler),
  onHeard: (handler) => listen(VOICE_CHANNELS.heard, handler),

  models: () => ipcRenderer.invoke(VOICE_CHANNELS.models),
  getModels: () => ipcRenderer.invoke(VOICE_CHANNELS.modelsGet),
  pickModel: () => ipcRenderer.invoke(VOICE_CHANNELS.modelsPick),
  cancelModels: () => ipcRenderer.send(VOICE_CHANNELS.modelsCancel),
  onModelsProgress: (handler) => listen(VOICE_CHANNELS.modelsProgress, handler),

  ai: aiBridge(AI_CHANNELS),
  subscription,

  getLanguage: () => ipcRenderer.invoke(APP_CHANNELS.getLanguage),
  onLanguageChanged: (handler) => listen(APP_CHANNELS.languageChanged, handler),
  getTheme: () => ipcRenderer.invoke(APP_CHANNELS.getTheme),
  onThemeChanged: (handler) => listen(APP_CHANNELS.themeChanged, handler),
  getAutoSaveDefault: () => ipcRenderer.invoke(APP_CHANNELS.getAutoSaveDefault),
  onAutoSaveDefaultChanged: (handler) => listen(APP_CHANNELS.autoSaveDefaultChanged, handler),
}

contextBridge.exposeInMainWorld('voiceApi', api)
contextBridge.exposeInMainWorld(SPLIT_PANE_BRIDGE_KEY, splitPaneBridge(ipcRenderer))
exposeSharedAiBridges()
installDropOpenBridge()
