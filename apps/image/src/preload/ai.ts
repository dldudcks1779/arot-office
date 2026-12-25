/** The AI part of the bridge. Never offers signing out or turning a connection off. */
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AiStreamChunk } from '@genoffice/ai-provider'
import { SUBSCRIPTION_IPC_CHANNELS } from '@genoffice/ai-provider/browser'
import { ACP_TOOL_BRIDGE_KEY } from '@genoffice/electron-utils/acp-tool-channels'
import { acpToolBridge } from '@genoffice/electron-utils/acp-tool-bridge'
import { APP_CHOICE_BRIDGE_KEY, appChoiceBridge } from '@genoffice/electron-utils/app-choice-bridge'
import { connectorAttachBridge } from '@genoffice/electron-utils/connector-attach-bridge'
import { CONNECTOR_ATTACH_BRIDGE_KEY } from '@genoffice/electron-utils/connector-attach-channels'
import { docAttachBridge } from '@genoffice/electron-utils/doc-attach-bridge'
import { DOC_ATTACH_BRIDGE_KEY } from '@genoffice/electron-utils/doc-attach-channels'
import { driveAiBridge } from '@genoffice/electron-utils/drive-ai-bridge'
import { FREE_SOLAR_BRIDGE_KEY, freeSolarBridge } from '@genoffice/electron-utils/free-solar-bridge'
import { mcpToolsBridge } from '@genoffice/electron-utils/mcp-tools-bridge'
import { outboundBridge } from '@genoffice/electron-utils/outbound-bridge'
import {
  PROJECT_FOLDER_BRIDGE_KEY,
  projectFolderBridge,
} from '@genoffice/electron-utils/project-folder-bridge'
import { userSkillsBridge } from '@genoffice/electron-utils/user-skills-bridge'
import { USER_SKILLS_BRIDGE_KEY } from '@genoffice/electron-utils/user-skills-channels'
import type { AiPanelPrefs } from '@genoffice/ui'
import { AI_CHANNELS, type ImageAiApi } from '../shared/ai-api'
import {
  SUBSCRIPTION_CONNECT_HELP_CHANNEL,
  SUBSCRIPTION_INSTALL_HELP_CHANNEL,
  SUBSCRIPTION_USAGE_CHANNEL,
  subscriptionLaunchResultOf,
  subscriptionMeteredResultOf,
  subscriptionStatusMapOf,
  type ImageSubscriptionApi,
} from '../shared/subscription-api'
import { listen } from './listen'

export const subscription: ImageSubscriptionApi = {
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
    listen<[unknown]>(SUBSCRIPTION_IPC_CHANNELS.changed, (raw) =>
      handler(subscriptionStatusMapOf(raw)),
    ),
  onUsage: (handler) =>
    listen<[unknown]>(SUBSCRIPTION_USAGE_CHANNEL, (usage) =>
      handler(Array.isArray(usage) ? usage : []),
    ),
  openInstallHelp: (provider) => ipcRenderer.invoke(SUBSCRIPTION_INSTALL_HELP_CHANNEL, provider),
  openConnectHelp: (path) => ipcRenderer.invoke(SUBSCRIPTION_CONNECT_HELP_CHANNEL, path),
}

/** `channels`: the attachments may have channels of their own, as in voice notes. */
export const aiBridge = (
  channels: Readonly<Record<keyof typeof AI_CHANNELS, string>>,
): ImageAiApi => ({
  getSettings: () => ipcRenderer.invoke(channels.getSettings),
  setSettings: (settings) => ipcRenderer.invoke(channels.setSettings, settings),
  onSettingsChanged: (handler) => listen<[]>(channels.settingsChanged, handler),
  getPanelPrefs: () => ipcRenderer.invoke(channels.getPanelPrefs),
  setPanelPrefs: (patch) => ipcRenderer.invoke(channels.setPanelPrefs, patch),
  onPanelPrefsChanged: (handler) => listen<[AiPanelPrefs]>(channels.panelPrefsChanged, handler),
  aiStream: (request) => ipcRenderer.invoke(channels.stream, request),
  aiStreamCancel: (requestId) => ipcRenderer.invoke(channels.streamCancel, requestId),
  onAiStream: (handler) => listen<[AiStreamChunk]>(channels.streamChunk, handler),
  openModelSettings: () => ipcRenderer.invoke(channels.openModelSettings),
  addAttachments: () => ipcRenderer.invoke(channels.addAttachments),
  addAttachmentPaths: (paths) => ipcRenderer.invoke(channels.addAttachmentPaths, paths),
  readAttachment: (path, offset, maxChars) =>
    ipcRenderer.invoke(channels.readAttachment, path, offset, maxChars),
  readAttachmentImage: (path) => ipcRenderer.invoke(channels.readAttachmentImage, path),
  addPastedImage: (bytes, ext) => ipcRenderer.invoke(channels.addPastedImage, bytes, ext),
  webSearch: (query, maxResults, callId) =>
    ipcRenderer.invoke(channels.webSearch, query, maxResults, callId),
  readUrl: (url, offset, callId) => ipcRenderer.invoke(channels.readUrl, url, offset, callId),
  cancelToolCall: (callId) => ipcRenderer.invoke(channels.toolCancel, callId),
  generateImage: (request) => ipcRenderer.invoke(channels.generateImage, request),
  resolveFilePath: (file) => webUtils.getPathForFile(file),
})
export const ai = aiBridge(AI_CHANNELS)

/** The bridges the shared panel parts look up by name, the same in every editor. */
export function exposeSharedAiBridges(): void {
  const appChoice = appChoiceBridge()
  contextBridge.exposeInMainWorld(FREE_SOLAR_BRIDGE_KEY, freeSolarBridge())
  contextBridge.exposeInMainWorld(APP_CHOICE_BRIDGE_KEY, {
    get: appChoice.get,
    onChange: appChoice.onChange,
  })
  contextBridge.exposeInMainWorld(PROJECT_FOLDER_BRIDGE_KEY, projectFolderBridge(ipcRenderer))
  contextBridge.exposeInMainWorld(USER_SKILLS_BRIDGE_KEY, userSkillsBridge())
  contextBridge.exposeInMainWorld(DOC_ATTACH_BRIDGE_KEY, docAttachBridge())
  contextBridge.exposeInMainWorld(CONNECTOR_ATTACH_BRIDGE_KEY, connectorAttachBridge())
  contextBridge.exposeInMainWorld('aiOfficeDriveAi', driveAiBridge())
  contextBridge.exposeInMainWorld('aiOfficeMcpTools', mcpToolsBridge())
  contextBridge.exposeInMainWorld('aiOfficeOutbound', outboundBridge())
  contextBridge.exposeInMainWorld(ACP_TOOL_BRIDGE_KEY, acpToolBridge())
}
