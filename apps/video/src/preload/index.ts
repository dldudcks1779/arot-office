/**
 * Preload of the video editor: `window.videoApi` for the editor page, and the
 * shell's shared bridges the other editors also expose (the AI panel's
 * included). It runs in the editor page only; the editing frame inside it
 * gets nothing from here.
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AiStreamChunk } from '@genoffice/ai-provider'
import { SUBSCRIPTION_IPC_CHANNELS } from '@genoffice/ai-provider/browser'
import type { ProjectApi } from '@genoffice/project-store'
import type { AiPanelPrefs } from '@genoffice/ui'
import { SPLIT_PANE_BRIDGE_KEY, splitPaneBridge } from '@genoffice/electron-utils/split-pane-bridge'
import { APP_CHOICE_BRIDGE_KEY, appChoiceBridge } from '@genoffice/electron-utils/app-choice-bridge'
import { FREE_SOLAR_BRIDGE_KEY, freeSolarBridge } from '@genoffice/electron-utils/free-solar-bridge'
import {
  PROJECT_FOLDER_BRIDGE_KEY,
  projectFolderBridge,
} from '@genoffice/electron-utils/project-folder-bridge'
import { driveAiBridge } from '@genoffice/electron-utils/drive-ai-bridge'
import { generateEditorBridge } from '@genoffice/electron-utils/generate-editor-bridge'
import { mcpToolsBridge } from '@genoffice/electron-utils/mcp-tools-bridge'
import { outboundBridge } from '@genoffice/electron-utils/outbound-bridge'
import { ACP_TOOL_BRIDGE_KEY } from '@genoffice/electron-utils/acp-tool-channels'
import { acpToolBridge } from '@genoffice/electron-utils/acp-tool-bridge'
import { userSkillsBridge } from '@genoffice/electron-utils/user-skills-bridge'
import { USER_SKILLS_BRIDGE_KEY } from '@genoffice/electron-utils/user-skills-channels'
import { docAttachBridge } from '@genoffice/electron-utils/doc-attach-bridge'
import { DOC_ATTACH_BRIDGE_KEY } from '@genoffice/electron-utils/doc-attach-channels'
import { connectorAttachBridge } from '@genoffice/electron-utils/connector-attach-bridge'
import { CONNECTOR_ATTACH_BRIDGE_KEY } from '@genoffice/electron-utils/connector-attach-channels'
import type { Lang } from '@genoffice/i18n'
import { AI_CHANNELS, APP_CHANNELS, VIDEO_CHANNELS } from '../shared/ipc'
import type {
  UiTheme,
  VideoAiApi,
  VideoApi,
  VideoCoreApi,
  VideoMusicStep,
  VideoProject,
  VideoSpeechState,
} from '../shared/ipc'
import {
  SUBSCRIPTION_CONNECT_HELP_CHANNEL,
  SUBSCRIPTION_INSTALL_HELP_CHANNEL,
  SUBSCRIPTION_USAGE_CHANNEL,
  subscriptionLaunchResultOf,
  subscriptionMeteredResultOf,
  subscriptionStatusMapOf,
} from '../shared/subscription-api'
import type { VideoSubscriptionApi } from '../shared/subscription-api'

/** Subscribes to a channel the main process sends on; returns the way to stop. */
function listen<Args extends unknown[]>(
  channel: string,
  handler: (...args: Args) => void,
): () => void {
  const listener = (_e: Electron.IpcRendererEvent, ...args: unknown[]) => handler(...(args as Args))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const core: VideoCoreApi = {
  start: () => ipcRenderer.invoke(VIDEO_CHANNELS.start),
  onProjectChanged: (handler) => listen<[VideoProject]>(VIDEO_CHANNELS.projectChanged, handler),
  readVideo: () => ipcRenderer.invoke(VIDEO_CHANNELS.read),
  applyVideoOps: (ops) => ipcRenderer.invoke(VIDEO_CHANNELS.apply, ops),
  undoVideoStep: (token) => ipcRenderer.invoke(VIDEO_CHANNELS.undo, token),
  redoVideoStep: (token) => ipcRenderer.invoke(VIDEO_CHANNELS.redo, token),
  onMusicStep: (handler) => listen<[VideoMusicStep]>(VIDEO_CHANNELS.musicStep, handler),
  backgroundOf: (clip) => ipcRenderer.invoke(VIDEO_CHANNELS.background, clip),
  captionSpeech: (replace) => ipcRenderer.invoke(VIDEO_CHANNELS.captionSpeech, replace),
  stopCaptionSpeech: () => ipcRenderer.send(VIDEO_CHANNELS.captionSpeechStop),
  dipMusic: (clips) => ipcRenderer.invoke(VIDEO_CHANNELS.dipMusic, clips),
  onSpeechState: (handler) => listen<[VideoSpeechState]>(VIDEO_CHANNELS.speechState, handler),
  answerSpeech: (yes) => ipcRenderer.send(VIDEO_CHANNELS.speechAnswer, yes),
  stopSpeech: () => ipcRenderer.send(VIDEO_CHANNELS.speechStop),
  exportVideo: () => ipcRenderer.invoke(VIDEO_CHANNELS.exportRun),
  stopExport: () => ipcRenderer.send(VIDEO_CHANNELS.exportStop),
  showExported: () => ipcRenderer.send(VIDEO_CHANNELS.exportShow),
  onExportProgress: (handler) => listen<[number]>(VIDEO_CHANNELS.exportProgress, handler),
  onExportRequest: (handler) => listen<[]>(VIDEO_CHANNELS.exportRequest, handler),
  getLanguage: () => ipcRenderer.invoke(APP_CHANNELS.getLanguage),
  onLanguageChanged: (handler) => listen<[Lang]>(APP_CHANNELS.languageChanged, handler),
  getTheme: () => ipcRenderer.invoke(APP_CHANNELS.getTheme),
  onThemeChanged: (handler) => listen<[UiTheme]>(APP_CHANNELS.themeChanged, handler),
}

// ---- the AI panel's bridge ----

// The subscription channels are registered once for the whole app by the docs
// main. Without that handler (standalone run) an invoke rejects; the panel
// reads that as "still checking".
const subscription: VideoSubscriptionApi = {
  statuses: async () =>
    subscriptionStatusMapOf(await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.statuses)),
  recheck: async (providers) =>
    subscriptionStatusMapOf(
      await ipcRenderer.invoke(
        SUBSCRIPTION_IPC_CHANNELS.recheck,
        providers ? { providers } : undefined,
      ),
    ),
  login: async (provider, mode) =>
    subscriptionLaunchResultOf(
      await ipcRenderer.invoke(
        SUBSCRIPTION_IPC_CHANNELS.login,
        mode ? { provider, mode } : { provider },
      ),
    ),
  install: async (provider) =>
    subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.install, { provider }),
    ),
  update: async (provider) =>
    subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.update, { provider }),
    ),
  cancelLogin: async (provider) =>
    subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.cancelLogin, { provider }),
    ),
  setMeteredAccepted: async (provider, accepted) =>
    subscriptionMeteredResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.metered, { provider, accepted }),
    ),
  onChanged: (handler) =>
    listen<[unknown]>(SUBSCRIPTION_IPC_CHANNELS.changed, (statuses) =>
      handler(subscriptionStatusMapOf(statuses)),
    ),
  onUsage: (handler) =>
    listen<[unknown]>(SUBSCRIPTION_USAGE_CHANNEL, (usage) =>
      handler(Array.isArray(usage) ? usage : []),
    ),
  openInstallHelp: async (provider) => {
    await ipcRenderer.invoke(SUBSCRIPTION_INSTALL_HELP_CHANNEL, provider)
  },
  openConnectHelp: async (path) => {
    await ipcRenderer.invoke(SUBSCRIPTION_CONNECT_HELP_CHANNEL, path)
  },
}

const ai: VideoAiApi = {
  pickAttachments: () => ipcRenderer.invoke(VIDEO_CHANNELS.filesPick),
  addAttachmentPaths: (paths) => ipcRenderer.invoke(VIDEO_CHANNELS.filesAdd, paths),
  addPastedImage: (data, ext) => ipcRenderer.invoke(VIDEO_CHANNELS.filesAddPastedImage, data, ext),
  readAttachment: (path, offset, maxChars) =>
    ipcRenderer.invoke(VIDEO_CHANNELS.filesRead, path, offset, maxChars),
  readAttachmentImage: (path) => ipcRenderer.invoke(VIDEO_CHANNELS.filesReadImage, path),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  openSourcePath: (path) => ipcRenderer.invoke(APP_CHANNELS.openSourcePath, path),
  getAiPanelPrefs: () => ipcRenderer.invoke(APP_CHANNELS.getAiPanelPrefs),
  setAiPanelPrefs: (patch) => ipcRenderer.invoke(APP_CHANNELS.setAiPanelPrefs, patch),
  onAiPanelPrefsChanged: (handler) =>
    listen<[AiPanelPrefs]>(APP_CHANNELS.aiPanelPrefsChanged, handler),
  getAiSettings: () => ipcRenderer.invoke(AI_CHANNELS.getSettings),
  setAiSettings: (settings) => ipcRenderer.invoke(AI_CHANNELS.setSettings, settings),
  onAiSettingsChanged: (handler) => listen<[]>(AI_CHANNELS.settingsChanged, handler),
  openAiModelSettings: () => ipcRenderer.invoke(AI_CHANNELS.openModelSettings),
  subscription,
  aiStream: (request) => ipcRenderer.invoke(AI_CHANNELS.stream, request),
  aiStreamCancel: (requestId) => ipcRenderer.invoke(AI_CHANNELS.streamCancel, requestId),
  onAiStream: (handler) => listen<[AiStreamChunk]>(AI_CHANNELS.streamChunk, handler),
  webSearch: (query, maxResults, callId) =>
    callId !== undefined
      ? ipcRenderer.invoke(AI_CHANNELS.webSearch, query, maxResults, callId)
      : ipcRenderer.invoke(AI_CHANNELS.webSearch, query, maxResults),
  readUrl: (url, offset, callId) =>
    callId !== undefined
      ? ipcRenderer.invoke(AI_CHANNELS.readUrl, url, offset, callId)
      : ipcRenderer.invoke(AI_CHANNELS.readUrl, url, offset),
  cancelToolCall: (callId) => ipcRenderer.invoke(AI_CHANNELS.toolCancel, callId),
}

const api: VideoApi = { ...core, ...ai }

/** Chat persistence: the shared project:* handlers are registered once by the shell */
const projectApi: Pick<ProjectApi, 'resolveChat' | 'appendChat' | 'loadChat' | 'rebindChat'> = {
  resolveChat: (args) => ipcRenderer.invoke('project:resolveChat', args),
  appendChat: (args) => ipcRenderer.invoke('project:appendChat', args),
  loadChat: (args) => ipcRenderer.invoke('project:loadChat', args),
  rebindChat: (args) => ipcRenderer.invoke('project:rebindChat', args),
}

contextBridge.exposeInMainWorld('videoApi', api)
// Whether AI is on (Settings › Editors and AI): this screen only reads and follows it
const appChoice = appChoiceBridge()
// Solar Free: where it stands and the person's own Upstage key, for the model chip and the AI pane
contextBridge.exposeInMainWorld(FREE_SOLAR_BRIDGE_KEY, freeSolarBridge())
contextBridge.exposeInMainWorld(APP_CHOICE_BRIDGE_KEY, {
  get: appChoice.get,
  onChange: appChoice.onChange,
})
contextBridge.exposeInMainWorld('projectApi', projectApi)
// Google Drive for this editor's AI: search and read only (decision 0033)
contextBridge.exposeInMainWorld('aiOfficeDriveAi', driveAiBridge())
contextBridge.exposeInMainWorld('aiOfficeGenerateEditor', generateEditorBridge())
contextBridge.exposeInMainWorld('aiOfficeOutbound', outboundBridge())
contextBridge.exposeInMainWorld(ACP_TOOL_BRIDGE_KEY, acpToolBridge())
// the person's MCP servers for this editor's AI: list and call approved tools (the shell checks each)
contextBridge.exposeInMainWorld('aiOfficeMcpTools', mcpToolsBridge())
// the person's skills: the AI panel's `/` list and skill reads, skill cards (shell main checks each)
contextBridge.exposeInMainWorld(USER_SKILLS_BRIDGE_KEY, userSkillsBridge())
// The shell's document picker, for this editor's AI attach button
contextBridge.exposeInMainWorld(DOC_ATTACH_BRIDGE_KEY, docAttachBridge())
contextBridge.exposeInMainWorld(CONNECTOR_ATTACH_BRIDGE_KEY, connectorAttachBridge())
// The shell's split panes: this view's pane role, and its way to ask for focus
contextBridge.exposeInMainWorld(SPLIT_PANE_BRIDGE_KEY, splitPaneBridge(ipcRenderer))
// project folders (decision 0088): main identifies this window, the bridge forwards ids only
contextBridge.exposeInMainWorld(PROJECT_FOLDER_BRIDGE_KEY, projectFolderBridge(ipcRenderer))
