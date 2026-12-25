import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcRendererEvent } from 'electron'
import {
  AI_MEDIA_PROVIDERS,
  AI_PROVIDERS,
  AI_SEARCH_PROVIDERS,
  FREE_AI_IPC_CHANNELS,
  FREE_PARTNER_IPC_CHANNELS,
  SUBSCRIPTION_IPC_CHANNELS,
  freeAiConnectResultOf,
  freeAiQuotaOf,
  freePartnerEnableResultOf,
  freePartnerStatusOf,
  getProviderAdapter,
} from '@genoffice/ai-provider/browser'
import type {
  AiLocalDiscoveryResult,
  AiLocalInspectionResult,
  AiLocalTestResult,
  AiSettings,
  CodexModelCatalog,
} from '@genoffice/ai-provider/browser'
import { installDropOpenBridge } from '@genoffice/electron-utils/drop-open'
import { mcpToolsBridge } from '@genoffice/electron-utils/mcp-tools-bridge'
import { outboundBridge } from '@genoffice/electron-utils/outbound-bridge'
import { ACP_TOOL_BRIDGE_KEY } from '@genoffice/electron-utils/acp-tool-channels'
import { acpToolBridge } from '@genoffice/electron-utils/acp-tool-bridge'
import { userSkillsBridge } from '@genoffice/electron-utils/user-skills-bridge'
import { APP_CHOICE_BRIDGE_KEY, appChoiceBridge } from '@genoffice/electron-utils/app-choice-bridge'
import { FREE_SOLAR_BRIDGE_KEY, freeSolarBridge } from '@genoffice/electron-utils/free-solar-bridge'
import { VERSION_TIMELINE_BRIDGE_KEY } from '@genoffice/electron-utils/version-timeline-channels'
import { versionTimelineBridge } from '@genoffice/electron-utils/version-timeline-bridge'
import {
  PROJECT_FOLDER_BRIDGE_KEY,
  projectFolderBridge,
} from '@genoffice/electron-utils/project-folder-bridge'
import { USER_SKILLS_BRIDGE_KEY } from '@genoffice/electron-utils/user-skills-channels'
import type { UpdateUiState } from '../shared/update-api'
import { AROT_UPDATE, type ArotUpdateState } from '../shared/arot-update'
import { normalizeAiPanelPrefs } from '@genoffice/ui/ai-panel-prefs'
import { normalizeDocZoom } from '@genoffice/ui/doc-zoom-pref'
import type {
  AuthorNameSetting,
  DefaultAppStatus,
  FolderListing,
  FolderRoot,
  MoveResult,
  HomeApi,
  RecentEntry,
  RecentPage,
  RenameResult,
  UiLanguage,
  FileSearchPage,
  FileSearchRerank,
  FileSearchSettings,
  HwpDefaultFormat,
} from '../shared/home-api'
import { HOME_CHANNELS } from '../shared/home-api'
import { createInbox } from './inbox'
import { normalizeSlidesAiFonts } from '@genoffice/ui/slides-ai-fonts'
import { RECOVERY_LIST_CHANNELS } from '../shared/recovery-list-api'
import { VOICE_SHELL_CHANNELS, type VoiceShellApi } from '../shared/voice-api'
import type {
  RecoveryListApi,
  RecoveryListItem,
  RecoveryListResult,
} from '../shared/recovery-list-api'
import { INTEGRATIONS_CHANNELS } from '../shared/integrations-api'
import type {
  IntegrationsApi,
  IntegrationsStatus,
  SkillInstallState,
} from '../shared/integrations-api'
import { RESULT_STORE_CHANNELS } from '../shared/result-store-api'
import { DRIVE_CHANNELS } from '../shared/drive-api'
import type { DriveApi, DriveUiState } from '../shared/drive-api'
import { MCP_SERVERS_CHANNELS, MCP_SERVERS_SETTINGS_KEY } from '../shared/mcp-servers-api'
import type { McpServersApi, McpServersSettingsView } from '../shared/mcp-servers-api'
import type { ResultStoreApi } from '../shared/result-store-api'
import type { TabsApi, TabSummary } from '../shared/tabs-api'
import { TABS_CHANNELS } from '../shared/tabs-api'
import { SPLIT_TABS_CHANNELS } from '../shared/split-view-api'
import {
  FILE_PANEL_CHANNELS,
  type FilePanelApi,
  type FilePanelDeleteFailure,
  type FilePanelDeleteResult,
  type FilePanelItemAction,
  type FilePanelQuickLookState,
  type FilePanelState,
} from '../shared/file-panel-api'
import type { SplitHint, SplitViewState } from '../shared/split-view-api'
import type { GenerateHomeApi } from '../shared/generate-api'
import { GENERATE_HOME_CHANNELS } from '../shared/generate-home-channels'
import type { PdfToolsHomeApi } from '../shared/pdf-tools-api'
import { PDF_TOOLS_HOME_CHANNELS } from '../shared/pdf-tools-home-channels'
import { AGENT_HOME_OPEN_CHANNEL } from '../shared/agent-home-channel'
import {
  QUICK_LOOK_HOME_CHANNELS,
  normalizeQuickLookSettings,
  type QuickLookHomeApi,
  type QuickLookSettings,
} from '../shared/quick-look-home'
import type { QuickLookPayload } from '../shared/quick-look-api'
import {
  HOME_KINDS_CHANNELS,
  normalizeHomeKinds,
  type HomeKindsApi,
  type HomeKindsSettings,
} from '../shared/home-kinds'
import {
  MOBILE_STORE_CHANNELS,
  normalizeMobileStoreState,
  type MobileStoreApi,
} from '../shared/mobile-store'
import {
  VIDEO_ADDON_CHANNELS,
  type VideoAddonApi,
  type VideoAddonState,
} from '../../../video/src/shared/addon'
import type { SubscriptionApi } from '../shared/subscription-api'
import {
  SHELL_SUBSCRIPTION_CHANNELS,
  subscriptionLaunchResultOf,
  subscriptionOffResultOf,
  subscriptionStatusMapOf,
} from '../shared/subscription-api'

// listened to from the start: Home subscribes only once it has mounted, and a
// request sent before that (a skill file dropped right after launch) must
// still open Settings
const openSettingsInbox = createInbox<{ section: string; field?: string }>()
ipcRenderer.on(
  HOME_CHANNELS.openSettings,
  (_event: IpcRendererEvent, target: { section: string; field?: string }) =>
    openSettingsInbox.push(target),
)

const UI_LANGUAGES: readonly UiLanguage[] = [
  'zh',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'th',
  'id',
  'ru',
  'ar',
  'pt',
  'it',
  'pl',
  'cs',
  'nl',
  'ms',
  'he',
  'hi',
  'zh-TW',
  'vi',
  'tr',
]

function isUiLanguage(value: unknown): value is UiLanguage {
  return UI_LANGUAGES.includes(value as UiLanguage)
}

const EMPTY_PAGE: RecentPage = { entries: [], total: 0, totalAll: 0 }

function asRecentPage(result: unknown): RecentPage {
  if (result && typeof result === 'object' && Array.isArray((result as RecentPage).entries)) {
    return result as RecentPage
  }
  return EMPTY_PAGE
}

const EMPTY_SEARCH: FileSearchPage = {
  hits: [],
  total: 0,
  index: { indexed: 0, pending: 0, scanning: false },
}

function asSearchPage(result: unknown): FileSearchPage {
  if (result && typeof result === 'object' && Array.isArray((result as FileSearchPage).hits)) {
    return result as FileSearchPage
  }
  return EMPTY_SEARCH
}

function normalizeDefaultAppStatus(result: unknown): DefaultAppStatus {
  const r = (result ?? {}) as Partial<DefaultAppStatus>
  const state = r.state
  return {
    state: state === 'default' || state === 'other' || state === 'unknown' ? state : 'unsupported',
    others: Array.isArray(r.others) ? r.others.filter((x) => typeof x === 'string') : [],
    manualOnly: r.manualOnly === true,
  }
}

function normalizeAuthorNameSetting(result: unknown): AuthorNameSetting {
  const r = (result ?? {}) as Partial<AuthorNameSetting>
  return {
    value: typeof r.value === 'string' ? r.value : '',
    fallback: typeof r.fallback === 'string' ? r.fallback : '',
  }
}

const homeApi: HomeApi = {
  arotUpdate: {
    get: () => ipcRenderer.invoke(AROT_UPDATE.get),
    onChange(cb) {
      const listener = (_event: IpcRendererEvent, state: ArotUpdateState) => cb(state)
      ipcRenderer.on(AROT_UPDATE.changed, listener)
      return () => ipcRenderer.removeListener(AROT_UPDATE.changed, listener)
    },
    openTokenPage: () => ipcRenderer.invoke(AROT_UPDATE.openTokenPage),
    configure: (token) => ipcRenderer.invoke(AROT_UPDATE.configure, token),
    disconnect: () => ipcRenderer.invoke(AROT_UPDATE.disconnect),
    check: () => ipcRenderer.invoke(AROT_UPDATE.check),
    restart: () => ipcRenderer.invoke(AROT_UPDATE.restart),
  },
  async recents(query) {
    return asRecentPage(await ipcRenderer.invoke(HOME_CHANNELS.recents, query))
  },
  async searchFiles(query) {
    return asSearchPage(await ipcRenderer.invoke(HOME_CHANNELS.searchFiles, query))
  },
  async rerankSearch(query) {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.rerankSearch, query)
    return result && typeof result === 'object' && Array.isArray((result as FileSearchRerank).order)
      ? (result as FileSearchRerank)
      : null
  },
  async getFileSearchSettings() {
    return (await ipcRenderer.invoke(HOME_CHANNELS.getFileSearchSettings)) as FileSearchSettings
  },
  async setFileSearchSettings(patch) {
    return (await ipcRenderer.invoke(
      HOME_CHANNELS.setFileSearchSettings,
      patch,
    )) as FileSearchSettings
  },
  async testFileSearchRerank(input) {
    const raw = ((await ipcRenderer.invoke(HOME_CHANNELS.testFileSearchRerank, input)) ?? {}) as {
      ok?: unknown
      error?: unknown
    }
    return raw.ok === true
      ? { ok: true }
      : { ok: false, error: typeof raw.error === 'string' ? raw.error : 'Connection failed' }
  },
  async starred(query) {
    return asRecentPage(await ipcRenderer.invoke(HOME_CHANNELS.starred, query))
  },
  async starredGroups() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.starredGroups)
    return Array.isArray(result) ? result.filter((g): g is string => typeof g === 'string') : []
  },
  async setStarredGroup(paths, group) {
    await ipcRenderer.invoke(HOME_CHANNELS.setStarredGroup, paths, group)
  },
  async statPaths(paths) {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.statPaths, paths)
    return Array.isArray(result) ? (result as RecentEntry[]) : []
  },
  async toggleStar(path) {
    if (typeof path !== 'string' || !path) throw new Error('Invalid path.')
    await ipcRenderer.invoke(HOME_CHANNELS.toggleStar, path)
  },
  async openHelp(topic) {
    await ipcRenderer.invoke(HOME_CHANNELS.openHelp, typeof topic === 'string' ? topic : undefined)
  },
  // knowledge-base ask panel (handlers live in the shell main, same process
  // that owns the index and the shared ai:stream registration)
  async kbList(scope) {
    return scope === undefined
      ? ipcRenderer.invoke('kb:list')
      : ipcRenderer.invoke('kb:list', { scope })
  },
  async kbSearch(query, scope) {
    return ipcRenderer.invoke('kb:search', scope === undefined ? query : { ...query, scope })
  },
  async kbRead(path, offset, scope) {
    return ipcRenderer.invoke(
      'kb:read',
      scope === undefined ? { path, offset } : { path, offset, scope },
    )
  },
  async kbOpenScope(group) {
    const scope: unknown = await ipcRenderer.invoke('kb:open-scope', group)
    if (typeof scope !== 'string' || !scope) throw new Error('knowledge-base scope is not open')
    return scope
  },
  async kbCloseScope(scope) {
    await ipcRenderer.invoke('kb:close-scope', scope)
  },
  async kbCreateDocument(request) {
    return ipcRenderer.invoke('kb:create-document', request)
  },
  async aiGetSettings() {
    return ipcRenderer.invoke('ai:get-settings')
  },
  async aiStream(request) {
    await ipcRenderer.invoke('ai:stream', request)
  },
  async aiStreamCancel(requestId) {
    await ipcRenderer.invoke('ai:stream-cancel', requestId)
  },
  onAiStream(handler) {
    const listener = (_event: Electron.IpcRendererEvent, chunk: unknown) => handler(chunk as never)
    ipcRenderer.on('ai:stream-chunk', listener)
    return () => ipcRenderer.removeListener('ai:stream-chunk', listener)
  },
  async openPath(path) {
    if (typeof path !== 'string' || !path) throw new Error('Invalid path.')
    await ipcRenderer.invoke(HOME_CHANNELS.openPath, path)
  },
  async browse() {
    await ipcRenderer.invoke(HOME_CHANNELS.browse)
  },
  async newDoc(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newDoc, opts)
  },
  async newSheet(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newSheet, opts)
  },
  async newSlide(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newSlide, opts)
  },
  async newMarkdown(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newMarkdown, opts)
  },
  async newHtml(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newHtml, opts)
  },
  async newMindmap(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newMindmap, opts)
  },
  async newDiagram(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newDiagram, opts)
  },
  async pasteImage() {
    await ipcRenderer.invoke(HOME_CHANNELS.pasteImage)
  },
  async newWhiteboard(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newWhiteboard, opts)
  },
  async newVoice(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newVoice, opts)
  },
  async newHwp(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newHwp, opts)
  },
  async newPdf(opts) {
    await ipcRenderer.invoke(HOME_CHANNELS.newPdf, opts)
  },
  async removeRecent(paths) {
    await ipcRenderer.invoke(HOME_CHANNELS.removeRecent, paths)
  },
  recentFileSettings: () => ipcRenderer.invoke(HOME_CHANNELS.recentFileSettings),
  setRecentFileSetting: (key, enabled) =>
    ipcRenderer.invoke(HOME_CHANNELS.setRecentFileSetting, key, enabled),
  clearRecentFiles: () => ipcRenderer.invoke(HOME_CHANNELS.clearRecentFiles),
  onRecentFilesChanged: (handler) => {
    const listener = (_event: IpcRendererEvent, settings: Parameters<typeof handler>[0]) =>
      handler(settings)
    ipcRenderer.on(HOME_CHANNELS.recentFilesChanged, listener)
    return () => ipcRenderer.removeListener(HOME_CHANNELS.recentFilesChanged, listener)
  },
  async unstarPaths(paths) {
    await ipcRenderer.invoke(HOME_CHANNELS.unstarPaths, paths)
  },
  async revealPath(path) {
    if (typeof path !== 'string' || !path) throw new Error('Invalid path.')
    await ipcRenderer.invoke(HOME_CHANNELS.revealPath, path)
  },
  async renameFile(path, newName) {
    if (typeof path !== 'string' || !path) throw new Error('Invalid path.')
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.renameFile, path, newName)
    return (result ?? { ok: false, error: 'Rename failed' }) as RenameResult
  },
  async duplicateFile(path) {
    if (typeof path !== 'string' || !path) throw new Error('Invalid path.')
    await ipcRenderer.invoke(HOME_CHANNELS.duplicateFile, path)
  },
  async deleteFiles(paths) {
    await ipcRenderer.invoke(HOME_CHANNELS.deleteFiles, paths)
  },
  async folderRoots() {
    return (await ipcRenderer.invoke(HOME_CHANNELS.folderRoots)) as FolderRoot[]
  },
  async addFolderRoot() {
    return (await ipcRenderer.invoke(HOME_CHANNELS.addFolderRoot)) as FolderRoot | null
  },
  async dropFolderRoots(paths) {
    return (await ipcRenderer.invoke(HOME_CHANNELS.dropFolderRoots, paths)) as FolderRoot[]
  },
  async removeFolderRoot(path) {
    await ipcRenderer.invoke(HOME_CHANNELS.removeFolderRoot, path)
  },
  pathForFile(file) {
    return webUtils.getPathForFile(file)
  },
  async listFolder(dir) {
    return (await ipcRenderer.invoke(HOME_CHANNELS.listFolder, dir)) as FolderListing
  },
  async createFolder(parent, name) {
    return (await ipcRenderer.invoke(HOME_CHANNELS.createFolder, parent, name)) as RenameResult
  },
  async renameFolder(dir, newName) {
    return (await ipcRenderer.invoke(HOME_CHANNELS.renameFolder, dir, newName)) as RenameResult
  },
  async movePaths(paths, targetDir, onConflict) {
    return (await ipcRenderer.invoke(
      HOME_CHANNELS.movePaths,
      paths,
      targetDir,
      onConflict,
    )) as MoveResult
  },
  async deleteFolder(dir) {
    await ipcRenderer.invoke(HOME_CHANNELS.deleteFolder, dir)
  },
  onFolderChanged(handler) {
    const listener = (_event: IpcRendererEvent, dirs: unknown) => {
      if (Array.isArray(dirs)) handler(dirs.filter((d): d is string => typeof d === 'string'))
    }
    ipcRenderer.on(HOME_CHANNELS.folderChanged, listener)
    return () => ipcRenderer.removeListener(HOME_CHANNELS.folderChanged, listener)
  },
  async openTrash() {
    await ipcRenderer.invoke(HOME_CHANNELS.openTrash)
  },
  async getLanguage() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getLanguage)
    return isUiLanguage(result) ? result : 'zh'
  },
  async setLanguage(lang) {
    if (!isUiLanguage(lang)) throw new Error('Invalid language.')
    await ipcRenderer.invoke(HOME_CHANNELS.setLanguage, lang)
  },
  async getUpdateChannel() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getUpdateChannel)
    return result === 'beta' ? 'beta' : 'stable'
  },
  async setUpdateChannel(channel) {
    // validated inline: a runtime import from ../shared/update-api would be
    // shared with the update.ts preload entry and get split into a chunk,
    // which sandboxed preload scripts cannot load (window.aiOffice would
    // silently disappear). Preload entries must stay single-file bundles.
    if (channel !== 'stable' && channel !== 'beta') throw new Error('Invalid update channel.')
    await ipcRenderer.invoke(HOME_CHANNELS.setUpdateChannel, channel)
  },
  async getAutoUpdateCheck() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getAutoUpdateCheck)
    return result !== false
  },
  async setAutoUpdateCheck(on) {
    if (typeof on !== 'boolean') throw new Error('Invalid update check setting.')
    await ipcRenderer.invoke(HOME_CHANNELS.setAutoUpdateCheck, on)
  },
  onOpenSettings(handler) {
    return openSettingsInbox.subscribe(handler)
  },
  async getAppVersion() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getAppVersion)
    return typeof result === 'string' ? result : ''
  },
  async getUpdateState() {
    const result: unknown = await ipcRenderer.invoke('update:get-state')
    return (result as UpdateUiState | null) ?? null
  },
  async openUpdateDialog() {
    const result: unknown = await ipcRenderer.invoke('update:open-for-update')
    return result === true
  },
  onUpdateStateChanged(handler: (state: UpdateUiState) => void) {
    const listener = (_e: IpcRendererEvent, state: UpdateUiState) => handler(state)
    ipcRenderer.on('update:state-changed', listener)
    return () => ipcRenderer.removeListener('update:state-changed', listener)
  },
  async onboardingSeen() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.onboardingSeen)
    return result === true
  },
  async setOnboardingSeen() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.setOnboardingSeen)
    return result === true
  },
  async getTheme() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getTheme)
    return result === 'dark' || result === 'light' ? result : 'system'
  },
  async setTheme(theme) {
    if (theme !== 'light' && theme !== 'dark' && theme !== 'system')
      throw new Error('Invalid theme.')
    await ipcRenderer.invoke(HOME_CHANNELS.setTheme, theme)
  },
  async getDocumentTheme() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getDocumentTheme)
    return result === 'dark' || result === 'light' ? result : 'follow'
  },
  async setDocumentTheme(theme) {
    if (theme !== 'light' && theme !== 'dark' && theme !== 'follow')
      throw new Error('Invalid document theme.')
    await ipcRenderer.invoke(HOME_CHANNELS.setDocumentTheme, theme)
  },
  async getAutoSaveDefault() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getAutoSaveDefault)
    const r = result as { on?: unknown; updatedAt?: unknown } | null
    return {
      on: r?.on === true,
      updatedAt: typeof r?.updatedAt === 'number' ? r.updatedAt : 0,
    }
  },
  async setAutoSaveDefault(on) {
    if (typeof on !== 'boolean') throw new Error('Invalid AutoSave default.')
    await ipcRenderer.invoke(HOME_CHANNELS.setAutoSaveDefault, on)
  },
  async getMcpStatus() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getMcpStatus)
    const r = result as {
      running?: unknown
      enabled?: unknown
      port?: unknown
      background?: unknown
      logging?: unknown
      url?: unknown
      capabilities?: unknown
      error?: unknown
    } | null
    return {
      running: r?.running === true,
      enabled: r?.enabled === true,
      port: typeof r?.port === 'number' ? r.port : 3093,
      background: r?.background === true,
      logging: r?.logging === true,
      url: typeof r?.url === 'string' ? r.url : null,
      capabilities: Array.isArray(r?.capabilities)
        ? r.capabilities.filter((c): c is string => typeof c === 'string')
        : ['docs'],
      ...(typeof r?.error === 'string' ? { error: r.error } : {}),
    }
  },
  async setMcpSettings(patch: {
    enabled?: boolean
    port?: number
    background?: boolean
    logging?: boolean
  }) {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.setMcpSettings, patch)
    const r = result as {
      running?: unknown
      enabled?: unknown
      port?: unknown
      background?: unknown
      logging?: unknown
      url?: unknown
      capabilities?: unknown
      error?: unknown
    } | null
    return {
      running: r?.running === true,
      enabled: r?.enabled === true,
      port: typeof r?.port === 'number' ? r.port : 3093,
      background: r?.background === true,
      logging: r?.logging === true,
      url: typeof r?.url === 'string' ? r.url : null,
      capabilities: Array.isArray(r?.capabilities)
        ? r.capabilities.filter((c): c is string => typeof c === 'string')
        : ['docs'],
      ...(typeof r?.error === 'string' ? { error: r.error } : {}),
    }
  },
  async getMcpLogs() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getMcpLogs)
    return Array.isArray(result) ? result.filter((l): l is string => typeof l === 'string') : []
  },
  async clearMcpLogs() {
    await ipcRenderer.invoke(HOME_CHANNELS.clearMcpLogs)
  },
  async openMcpLogFile() {
    await ipcRenderer.invoke(HOME_CHANNELS.openMcpLogFile)
  },
  async getAuthorName() {
    return normalizeAuthorNameSetting(await ipcRenderer.invoke(HOME_CHANNELS.getAuthorName))
  },
  async setAuthorName(value) {
    return normalizeAuthorNameSetting(await ipcRenderer.invoke(HOME_CHANNELS.setAuthorName, value))
  },
  async getAiPanelPrefs() {
    return normalizeAiPanelPrefs(await ipcRenderer.invoke(HOME_CHANNELS.getAiPanelPrefs))
  },
  async setAiPanelPrefs(patch) {
    return normalizeAiPanelPrefs(await ipcRenderer.invoke(HOME_CHANNELS.setAiPanelPrefs, patch))
  },
  async getDocDefaultZoom() {
    return normalizeDocZoom(await ipcRenderer.invoke(HOME_CHANNELS.getDocDefaultZoom))
  },
  async setDocDefaultZoom(percent) {
    return normalizeDocZoom(await ipcRenderer.invoke(HOME_CHANNELS.setDocDefaultZoom, percent))
  },
  async getUiScale() {
    const value: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getUiScale)
    return typeof value === 'number' ? value : 1
  },
  async setUiScale(scale) {
    const value: unknown = await ipcRenderer.invoke(HOME_CHANNELS.setUiScale, scale)
    return typeof value === 'number' ? value : 1
  },
  async getDefaultSaveDir() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getDefaultSaveDir)
    return typeof result === 'string' ? result : ''
  },
  async getDefaultAppStatus() {
    return normalizeDefaultAppStatus(await ipcRenderer.invoke(HOME_CHANNELS.getDefaultAppStatus))
  },
  async setDefaultApp() {
    return normalizeDefaultAppStatus(await ipcRenderer.invoke(HOME_CHANNELS.setDefaultApp))
  },
  async pickDefaultSaveDir() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.pickDefaultSaveDir)
    return typeof result === 'string' && result ? result : null
  },
  async getHwpDefaultFormat() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getHwpDefaultFormat)
    return (result === 'hwpx' ? 'hwpx' : 'hwp') satisfies HwpDefaultFormat
  },
  async setHwpDefaultFormat(format) {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.setHwpDefaultFormat, format)
    return (result === 'hwpx' ? 'hwpx' : 'hwp') satisfies HwpDefaultFormat
  },
  async getHwpBackupDir() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.getHwpBackupDir)
    return typeof result === 'string' && result ? result : null
  },
  async setHwpBackupDir(dir) {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.setHwpBackupDir, dir)
    return typeof result === 'string' && result ? result : null
  },
  async pickHwpBackupDir() {
    const result: unknown = await ipcRenderer.invoke(HOME_CHANNELS.pickHwpBackupDir)
    return typeof result === 'string' && result ? result : null
  },
  async getSlidesAiFonts() {
    return normalizeSlidesAiFonts(await ipcRenderer.invoke(HOME_CHANNELS.getSlidesAiFonts), '')
  },
  async setSlidesAiFonts(fonts) {
    return normalizeSlidesAiFonts(
      await ipcRenderer.invoke(HOME_CHANNELS.setSlidesAiFonts, fonts),
      '',
    )
  },
  // the app-wide handler the docs module registers (the editors' font pickers use it too)
  fontFamilyInfo: (families) => ipcRenderer.invoke('app:font-family-info', families),
  onThemeChanged(handler) {
    const listener = (_event: Electron.IpcRendererEvent, theme: unknown) => {
      if (theme === 'light' || theme === 'dark' || theme === 'system') handler(theme)
    }
    ipcRenderer.on('app:theme-changed', listener)
    return () => ipcRenderer.removeListener('app:theme-changed', listener)
  },
  onDocumentThemeChanged(handler) {
    const listener = (_event: Electron.IpcRendererEvent, theme: unknown) => {
      if (theme === 'light' || theme === 'dark' || theme === 'follow') handler(theme)
    }
    ipcRenderer.on('app:document-theme-changed', listener)
    return () => ipcRenderer.removeListener('app:document-theme-changed', listener)
  },
  async openGitHubRepo() {
    await ipcRenderer.invoke(HOME_CHANNELS.openGitHubRepo)
  },
  async openFeedbackSurvey() {
    await ipcRenderer.invoke(HOME_CHANNELS.openFeedbackSurvey)
  },
  async openLicenseNotices() {
    await ipcRenderer.invoke(HOME_CHANNELS.openLicenseNotices)
  },
  async openRightsContact() {
    await ipcRenderer.invoke(HOME_CHANNELS.openRightsContact)
  },
  // AI settings channels are registered once by the shell's aggregated docs handlers
  onAiSettingsChanged(handler) {
    const listener = () => handler()
    ipcRenderer.on('ai:settings-changed', listener)
    return () => ipcRenderer.removeListener('ai:settings-changed', listener)
  },
  async getAiSettings() {
    return (await ipcRenderer.invoke('ai:get-settings')) as AiSettings
  },
  async setAiSettings(settings) {
    await ipcRenderer.invoke('ai:set-settings', settings)
  },
  getAiProviders() {
    return AI_PROVIDERS.map((meta) => {
      let defaultBaseUrl = ''
      // custom has no default — it stays ''
      if (!meta.needsBaseUrl && !meta.needsCliPath) {
        defaultBaseUrl = getProviderAdapter(meta.id).resolveEndpoint({
          apiKey: '',
          model: meta.defaultModel,
        }).baseUrl
      }
      return { ...meta, defaultBaseUrl }
    })
  },
  async getCodexModels(cliPath) {
    return (await ipcRenderer.invoke('ai:codex-models', cliPath)) as CodexModelCatalog
  },
  async getCustomModels(baseUrl, apiKey) {
    return (await ipcRenderer.invoke('ai:custom-models', { baseUrl, apiKey })) as CodexModelCatalog
  },
  async getLocalModels(input) {
    return (await ipcRenderer.invoke('ai:local-models', input)) as AiLocalDiscoveryResult
  },
  async inspectLocalModel(input) {
    return (await ipcRenderer.invoke('ai:local-inspect', input)) as AiLocalInspectionResult
  },
  async testLocalModel(input) {
    return (await ipcRenderer.invoke('ai:local-test', input)) as AiLocalTestResult
  },
  async cancelLocalTest(testId) {
    return (await ipcRenderer.invoke('ai:local-test-cancel', { testId })) === true
  },
  async testAiSettings(settings) {
    const result: unknown = await ipcRenderer.invoke('ai:chat', {
      settings,
      system: 'You are a connectivity test. Reply with the single word OK.',
      user: 'ping',
    })
    const raw = (result ?? {}) as { ok?: unknown; error?: unknown }
    return raw.ok === true
      ? { ok: true }
      : { ok: false, error: typeof raw.error === 'string' ? raw.error : 'Connection failed' }
  },
  async aiToolCapabilities() {
    const raw: unknown = await ipcRenderer.invoke('ai:tool-capabilities')
    const image = (raw as { imageGeneration?: { available?: unknown } } | null)?.imageGeneration
    return typeof image?.available === 'boolean'
      ? { imageGeneration: { available: image.available } }
      : null
  },
  getAiMediaProviders() {
    return AI_MEDIA_PROVIDERS
  },
  getAiSearchProviders() {
    return AI_SEARCH_PROVIDERS
  },
  async testAiSearchSettings(input) {
    const raw = ((await ipcRenderer.invoke('ai:search-test', input)) ?? {}) as {
      ok?: unknown
      error?: unknown
    }
    return raw.ok === true
      ? { ok: true }
      : { ok: false, error: typeof raw.error === 'string' ? raw.error : 'Connection failed' }
  },
  async testAiMediaSettings(input) {
    const raw = ((await ipcRenderer.invoke('ai:media-test', input)) ?? {}) as {
      ok?: unknown
      error?: unknown
    }
    return raw.ok === true
      ? { ok: true }
      : { ok: false, error: typeof raw.error === 'string' ? raw.error : 'Connection failed' }
  },
  async openAiModelSettings() {
    await ipcRenderer.invoke('ai:open-model-settings')
  },
  async connectFreeAi(input) {
    return freeAiConnectResultOf(await ipcRenderer.invoke(FREE_AI_IPC_CHANNELS.connect, input))
  },
  async cancelFreeAiConnect() {
    await ipcRenderer.invoke(FREE_AI_IPC_CHANNELS.cancel)
  },
  async disconnectFreeAi(provider) {
    await ipcRenderer.invoke(FREE_AI_IPC_CHANNELS.disconnect, { provider })
  },
  async getFreeAiQuota(provider) {
    return freeAiQuotaOf(await ipcRenderer.invoke(FREE_AI_IPC_CHANNELS.quota, { provider }))
  },
  async openFreeAiKeyPage(provider) {
    await ipcRenderer.invoke(FREE_AI_IPC_CHANNELS.openKeyPage, { provider })
  },
  async enableFreeSolar() {
    return freePartnerEnableResultOf(await ipcRenderer.invoke(FREE_PARTNER_IPC_CHANNELS.enable))
  },
  async disableFreeSolar() {
    return freePartnerStatusOf(await ipcRenderer.invoke(FREE_PARTNER_IPC_CHANNELS.disable))
  },
  async getFreeSolarStatus(refresh) {
    return freePartnerStatusOf(
      await ipcRenderer.invoke(FREE_PARTNER_IPC_CHANNELS.status, { refresh: refresh === true }),
    )
  },
  onFreeSolarChanged(handler) {
    const listener = (_event: IpcRendererEvent, raw: unknown) => handler(freePartnerStatusOf(raw))
    ipcRenderer.on(FREE_PARTNER_IPC_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(FREE_PARTNER_IPC_CHANNELS.changed, listener)
  },
}

contextBridge.exposeInMainWorld('aiOffice', homeApi)

/** recordings: what runs, what is in no file yet, and the models that write them down */
const listen = <T>(channel: string, handler: (value: T) => void): (() => void) => {
  const listener = (_event: IpcRendererEvent, value: T): void => handler(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}
const voiceShellApi: VoiceShellApi = {
  recording: () => ipcRenderer.invoke(VOICE_SHELL_CHANNELS.recording),
  onRecording: (handler) => listen(VOICE_SHELL_CHANNELS.recordingChanged, handler),
  showRecording: () => void ipcRenderer.invoke(VOICE_SHELL_CHANNELS.showRecording),
  unsaved: () => ipcRenderer.invoke(VOICE_SHELL_CHANNELS.unsaved),
  onUnsavedChanged: (handler) => listen(VOICE_SHELL_CHANNELS.unsavedChanged, handler),
  openUnsaved: (session) => void ipcRenderer.invoke(VOICE_SHELL_CHANNELS.openUnsaved, session),
  deleteUnsaved: (session) => ipcRenderer.invoke(VOICE_SHELL_CHANNELS.deleteUnsaved, session),
  modelsSize: () => ipcRenderer.invoke(VOICE_SHELL_CHANNELS.modelsSize),
  removeModels: () => ipcRenderer.invoke(VOICE_SHELL_CHANNELS.removeModels),
}
contextBridge.exposeInMainWorld('aiOfficeVoice', voiceShellApi)

const integrationsApi: IntegrationsApi = {
  async status() {
    return (await ipcRenderer.invoke(INTEGRATIONS_CHANNELS.status)) as IntegrationsStatus
  },
  async skillUpdateDue() {
    return (await ipcRenderer.invoke(INTEGRATIONS_CHANNELS.skillUpdateDue)) === true
  },
  async installSkill(target) {
    return (await ipcRenderer.invoke(
      INTEGRATIONS_CHANNELS.installSkill,
      target,
    )) as SkillInstallState
  },
  async uninstallSkill(agentId) {
    return (await ipcRenderer.invoke(
      INTEGRATIONS_CHANNELS.uninstallSkill,
      agentId,
    )) as SkillInstallState
  },
  async pickSkillDir(title) {
    const r: unknown = await ipcRenderer.invoke(INTEGRATIONS_CHANNELS.pickSkillDir, title)
    return typeof r === 'string' ? r : null
  },
  async saveSkillZip(title) {
    const r: unknown = await ipcRenderer.invoke(INTEGRATIONS_CHANNELS.saveSkillZip, title)
    return typeof r === 'string' ? r : null
  },
  async copyText(text) {
    await ipcRenderer.invoke(INTEGRATIONS_CHANNELS.copyText, text)
  },
}
contextBridge.exposeInMainWorld('aiOfficeIntegrations', integrationsApi)

const resultStoreApi: ResultStoreApi = {
  async size() {
    const r: unknown = await ipcRenderer.invoke(RESULT_STORE_CHANNELS.size)
    return typeof r === 'number' && Number.isFinite(r) && r >= 0 ? r : 0
  },
  async deleteAll() {
    await ipcRenderer.invoke(RESULT_STORE_CHANNELS.deleteAll)
  },
}
contextBridge.exposeInMainWorld('aiOfficeResultStore', resultStoreApi)

// Google Drive (decisions 0033, 0085): state, picking, listing and opening.
// Main keeps the tokens; this bridge only carries states, file lists and file ids.
const driveApi: DriveApi = {
  state: () => ipcRenderer.invoke(DRIVE_CHANNELS.state) as Promise<DriveUiState>,
  onStateChanged(listener) {
    const handler = (_event: IpcRendererEvent, state: DriveUiState) => listener(state)
    ipcRenderer.on(DRIVE_CHANNELS.stateChanged, handler)
    return () => {
      ipcRenderer.removeListener(DRIVE_CHANNELS.stateChanged, handler)
    }
  },
  connect: () => ipcRenderer.invoke(DRIVE_CHANNELS.connect),
  async cancelConnect() {
    await ipcRenderer.invoke(DRIVE_CHANNELS.cancelConnect)
  },
  async disconnect() {
    await ipcRenderer.invoke(DRIVE_CHANNELS.disconnect)
  },
  setAiAccess: (on) => ipcRenderer.invoke(DRIVE_CHANNELS.setAiAccess, on === true),
  setTrainingAck: (on) => ipcRenderer.invoke(DRIVE_CHANNELS.setTrainingAck, on === true),
  list: (listing, pageToken) => ipcRenderer.invoke(DRIVE_CHANNELS.list, listing, pageToken),
  open: (fileId) => ipcRenderer.invoke(DRIVE_CHANNELS.open, fileId),
  pickOpen: () => ipcRenderer.invoke(DRIVE_CHANNELS.pickOpen),
}
contextBridge.exposeInMainWorld('aiOfficeDrive', driveApi)

// The person's MCP servers in Settings → Integrations (user MCP spec 4). Only
// this window gets these calls, and main answers them for this window only;
// secrets go in and never come back (a screen sees "saved" and the last four
// characters). The AI windows' own bridge is `aiOfficeMcpTools`, not this.
const mcpServersApi: McpServersApi = {
  list: () => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.list),
  onChanged(listener) {
    const handler = (_event: IpcRendererEvent, view: McpServersSettingsView) => listener(view)
    ipcRenderer.on(MCP_SERVERS_CHANNELS.changed, handler)
    return () => {
      ipcRenderer.removeListener(MCP_SERVERS_CHANNELS.changed, handler)
    }
  },
  onOpenServer(listener) {
    const handler = (_event: IpcRendererEvent, id: unknown) => {
      if (typeof id === 'string') listener(id)
    }
    ipcRenderer.on(MCP_SERVERS_CHANNELS.openServer, handler)
    return () => {
      ipcRenderer.removeListener(MCP_SERVERS_CHANNELS.openServer, handler)
    }
  },
  parsePaste: (text) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.parsePaste, text),
  add: (input) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.add, input),
  edit: (id, patch) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.edit, id, patch),
  remove: (id) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.remove, id),
  test: (id) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.test, id),
  signIn: (id) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.signIn, id),
  async cancelSignIn(id) {
    await ipcRenderer.invoke(MCP_SERVERS_CHANNELS.cancelSignIn, id)
  },
  approveTool: (id, tool) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.approveTool, id, tool),
  approveInstructions: (id) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.approveInstructions, id),
  approveLaunch: (id, planFingerprint) =>
    ipcRenderer.invoke(MCP_SERVERS_CHANNELS.approveLaunch, id, planFingerprint),
  setToolPermission: (id, tool, permission) =>
    ipcRenderer.invoke(MCP_SERVERS_CHANNELS.setToolPermission, id, tool, permission),
  setKeepResultsInside: (id, on) =>
    ipcRenderer.invoke(MCP_SERVERS_CHANNELS.setKeepResultsInside, id, on === true),
  setEnabled: (id, on) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.setEnabled, id, on === true),
  markToolsSeen: (id) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.markToolsSeen, id),
  plannedLaunch: (id) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.plannedLaunch, id),
  answerRuntimeDownload: (id, download) =>
    ipcRenderer.invoke(MCP_SERVERS_CHANNELS.answerRuntimeDownload, id, download === true),
  retry: (id) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.retry, id),
  connectPreset: (input) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.connectPreset, input),
  pickVaultFolder: () => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.pickVaultFolder),
  addVault: (input) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.addVault, input),
  removeVault: (vaultId) => ipcRenderer.invoke(MCP_SERVERS_CHANNELS.removeVault, vaultId),
  renameVault: (vaultId, name) =>
    ipcRenderer.invoke(MCP_SERVERS_CHANNELS.renameVault, vaultId, name),
  setVaultEnabled: (vaultId, enabled) =>
    ipcRenderer.invoke(MCP_SERVERS_CHANNELS.setVaultEnabled, vaultId, enabled === true),
}
contextBridge.exposeInMainWorld(MCP_SERVERS_SETTINGS_KEY, mcpServersApi)

// the person's skills: settings → skills, the home AI question's `/` list,
// skill reads and cards (the main process checks every request again)
contextBridge.exposeInMainWorld(USER_SKILLS_BRIDGE_KEY, userSkillsBridge())
// project folders (decision 0088): the home ask and the home project screen
contextBridge.exposeInMainWorld(PROJECT_FOLDER_BRIDGE_KEY, projectFolderBridge(ipcRenderer))
// the home AI question's outbound guard: the internet-tools switch and the address
// question (decision 0062); without it the guard in the renderer blocks nothing
contextBridge.exposeInMainWorld('aiOfficeOutbound', outboundBridge())
contextBridge.exposeInMainWorld(ACP_TOOL_BRIDGE_KEY, acpToolBridge())
// the person's MCP servers for the home AI question: list and call approved tools
// (the main process checks each). The home window gets no Drive bridge.
contextBridge.exposeInMainWorld('aiOfficeMcpTools', mcpToolsBridge())

// Subscription channels are registered once for the whole app by the docs main.
// Until that handler exists an invoke rejects; the renderer reads that as
// "still checking" (see renderer/src/subscription-client.ts).
const subscriptionApi: SubscriptionApi = {
  async statuses() {
    return subscriptionStatusMapOf(await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.statuses))
  },
  async recheck(providers) {
    return subscriptionStatusMapOf(
      await ipcRenderer.invoke(
        SUBSCRIPTION_IPC_CHANNELS.recheck,
        providers ? { providers } : undefined,
      ),
    )
  },
  async login(provider, mode) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(
        SUBSCRIPTION_IPC_CHANNELS.login,
        mode ? { provider, mode } : { provider },
      ),
    )
  },
  async logout(provider) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.logout, { provider }),
    )
  },
  async install(provider) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.install, { provider }),
    )
  },
  async update(provider) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.update, { provider }),
    )
  },
  async cancelLogin(provider) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.cancelLogin, { provider }),
    )
  },
  async setMeteredAccepted(provider, accepted) {
    const result: unknown = await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.metered, {
      provider,
      accepted,
    })
    const raw = (result ?? {}) as { ok?: unknown; statuses?: unknown }
    return { ok: raw.ok === true, statuses: subscriptionStatusMapOf(raw.statuses) }
  },
  async setSubscriptionOff(provider, off) {
    return subscriptionOffResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.off, { provider, off }),
    )
  },
  async codexImageAvailable() {
    return (await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.codexImage)) === true
  },
  onChanged(handler) {
    const listener = (_event: IpcRendererEvent, statuses: unknown) =>
      handler(subscriptionStatusMapOf(statuses))
    ipcRenderer.on(SUBSCRIPTION_IPC_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(SUBSCRIPTION_IPC_CHANNELS.changed, listener)
  },
  async openInstallHelp(provider) {
    await ipcRenderer.invoke(SHELL_SUBSCRIPTION_CHANNELS.openInstallHelp, provider)
  },
  async openConnectHelp(path) {
    await ipcRenderer.invoke(SHELL_SUBSCRIPTION_CHANNELS.openConnectHelp, path)
  },
}
contextBridge.exposeInMainWorld('aiOfficeSubscription', subscriptionApi)

const tabsApi: TabsApi = {
  async list() {
    const result: unknown = await ipcRenderer.invoke(TABS_CHANNELS.list)
    return Array.isArray(result) ? (result as TabSummary[]) : []
  },
  async activate(id) {
    await ipcRenderer.invoke(TABS_CHANNELS.activate, id)
  },
  async close(id) {
    await ipcRenderer.invoke(TABS_CHANNELS.close, id)
  },
  async showMenu(x, y) {
    await ipcRenderer.invoke(TABS_CHANNELS.showMenu, x, y)
  },
  async showNewMenu(x, y) {
    await ipcRenderer.invoke(TABS_CHANNELS.showNewMenu, x, y)
  },
  async showTabMenu(id, x, y) {
    await ipcRenderer.invoke(TABS_CHANNELS.showTabMenu, id, x, y)
  },
  async detach(id) {
    await ipcRenderer.invoke(TABS_CHANNELS.detach, id)
  },
  async tearOff(id, screenX, screenY) {
    const result: unknown = await ipcRenderer.invoke(TABS_CHANNELS.tearOff, id, screenX, screenY)
    return result === true
  },
  dragTornWindow(screenX, screenY) {
    ipcRenderer.send(TABS_CHANNELS.dragTornWindow, screenX, screenY)
  },
  async dockTornWindow(index) {
    await ipcRenderer.invoke(TABS_CHANNELS.dockTornWindow, index)
  },
  async endTornDrag() {
    await ipcRenderer.invoke(TABS_CHANNELS.endTornDrag)
  },
  onDockPreview(handler) {
    const listener = (_event: IpcRendererEvent, preview: { x: number } | null) =>
      handler(preview && typeof preview.x === 'number' ? { x: preview.x } : null)
    ipcRenderer.on(TABS_CHANNELS.dockPreview, listener)
    return () => ipcRenderer.removeListener(TABS_CHANNELS.dockPreview, listener)
  },
  reportDockIndex(index) {
    ipcRenderer.send(TABS_CHANNELS.dockIndex, index)
  },
  async showAppMenu(x, y) {
    await ipcRenderer.invoke(TABS_CHANNELS.showAppMenu, x, y)
  },
  async reorder(id, toIndex) {
    await ipcRenderer.invoke(TABS_CHANNELS.reorder, id, toIndex)
  },
  onChanged(handler) {
    const listener = (_event: IpcRendererEvent, tabs: TabSummary[]) => handler(tabs)
    ipcRenderer.on(TABS_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(TABS_CHANNELS.changed, listener)
  },
  async getSplit() {
    return (await ipcRenderer.invoke(SPLIT_TABS_CHANNELS.get)) as SplitViewState | null
  },
  setSplitRatio(ratio) {
    ipcRenderer.send(SPLIT_TABS_CHANNELS.setRatio, ratio)
  },
  onSplitChanged(handler) {
    const listener = (_event: IpcRendererEvent, state: SplitViewState | null) => handler(state)
    ipcRenderer.on(SPLIT_TABS_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(SPLIT_TABS_CHANNELS.changed, listener)
  },
  onSplitHint(handler) {
    const listener = (_event: IpcRendererEvent, hint: SplitHint | null) => handler(hint)
    ipcRenderer.on(SPLIT_TABS_CHANNELS.hint, listener)
    return () => ipcRenderer.removeListener(SPLIT_TABS_CHANNELS.hint, listener)
  },
  notifyChromePressed() {
    ipcRenderer.send(TABS_CHANNELS.chromePressed)
  },
  onChromePressed(handler) {
    const listener = () => handler()
    ipcRenderer.on('app:chrome-pressed', listener)
    return () => ipcRenderer.removeListener('app:chrome-pressed', listener)
  },
  onStartRename(handler) {
    const listener = (_event: IpcRendererEvent, id: unknown) => {
      if (typeof id === 'string') handler(id)
    }
    ipcRenderer.on(TABS_CHANNELS.startRename, listener)
    return () => ipcRenderer.removeListener(TABS_CHANNELS.startRename, listener)
  },
}

contextBridge.exposeInMainWorld('aiOfficeTabs', tabsApi)

const ITEM_ACTIONS: ReadonlySet<FilePanelItemAction> = new Set([
  'open',
  'quickLook',
  'reveal',
  'copyPath',
  'addRoot',
  'delete',
])

const DELETE_FAILURES: ReadonlySet<FilePanelDeleteFailure> = new Set([
  'cancelled',
  'open',
  'not-allowed',
  'missing',
  'failed',
])

function asFilePanelDeleteResult(raw: unknown): FilePanelDeleteResult {
  if (raw && typeof raw === 'object') {
    const rec = raw as { ok?: unknown; reason?: unknown }
    if (rec.ok === true) return { ok: true }
    if (
      typeof rec.reason === 'string' &&
      DELETE_FAILURES.has(rec.reason as FilePanelDeleteFailure)
    ) {
      return { ok: false, reason: rec.reason as FilePanelDeleteFailure }
    }
  }
  return { ok: false, reason: 'failed' }
}

const filePanelApi: FilePanelApi = {
  async get() {
    return (await ipcRenderer.invoke(FILE_PANEL_CHANNELS.get)) as FilePanelState
  },
  setOpen(open) {
    ipcRenderer.send(FILE_PANEL_CHANNELS.setOpen, open)
  },
  setWidth(width, commit) {
    ipcRenderer.send(FILE_PANEL_CHANNELS.setWidth, width, commit)
  },
  onChanged(handler) {
    const listener = (_event: IpcRendererEvent, state: FilePanelState) => handler(state)
    ipcRenderer.on(FILE_PANEL_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(FILE_PANEL_CHANNELS.changed, listener)
  },
  async listDocumentFolder(dir) {
    const result = (await ipcRenderer.invoke(
      FILE_PANEL_CHANNELS.listDocumentFolder,
      dir,
    )) as FolderListing | null
    return result ?? { dir, folders: [], files: [], missing: true }
  },
  async showItemMenu(kind, path, x, y, canAddRoot) {
    const result: unknown = await ipcRenderer.invoke(
      FILE_PANEL_CHANNELS.itemMenu,
      kind,
      path,
      x,
      y,
      canAddRoot,
    )
    return typeof result === 'string' && ITEM_ACTIONS.has(result as FilePanelItemAction)
      ? (result as FilePanelItemAction)
      : null
  },
  async quickLookOpen(path, nav) {
    return (await ipcRenderer.invoke(FILE_PANEL_CHANNELS.quickLookOpen, path, nav)) === true
  },
  quickLookClose() {
    ipcRenderer.send(FILE_PANEL_CHANNELS.quickLookClose)
  },
  onQuickLookChanged(handler) {
    const listener = (_event: IpcRendererEvent, state: unknown) => {
      if (!state || typeof state !== 'object') return
      const rec = state as Partial<FilePanelQuickLookState>
      handler({
        open: rec.open === true,
        path: typeof rec.path === 'string' ? rec.path : null,
      })
    }
    ipcRenderer.on(FILE_PANEL_CHANNELS.quickLookChanged, listener)
    return () => ipcRenderer.removeListener(FILE_PANEL_CHANNELS.quickLookChanged, listener)
  },
  onQuickLookStep(handler) {
    const listener = (_event: IpcRendererEvent, delta: unknown) => {
      if (delta === -1 || delta === 1) handler(delta)
    }
    ipcRenderer.on(FILE_PANEL_CHANNELS.quickLookStep, listener)
    return () => ipcRenderer.removeListener(FILE_PANEL_CHANNELS.quickLookStep, listener)
  },
  async deleteFile(path) {
    if (typeof path !== 'string' || !path) return { ok: false, reason: 'not-allowed' }
    return asFilePanelDeleteResult(await ipcRenderer.invoke(FILE_PANEL_CHANNELS.deleteFile, path))
  },
  onQuickLookDelete(handler) {
    const listener = (_event: IpcRendererEvent, path: unknown) => {
      if (typeof path === 'string' && path) handler(path)
    }
    ipcRenderer.on(FILE_PANEL_CHANNELS.quickLookDelete, listener)
    return () => ipcRenderer.removeListener(FILE_PANEL_CHANNELS.quickLookDelete, listener)
  },
}

contextBridge.exposeInMainWorld('aiOfficeFilePanel', filePanelApi)

// Home's entry points into the generate window ("make a new document from these files")
const generateHomeApi: GenerateHomeApi = {
  async openWithPaths(paths) {
    await ipcRenderer.invoke(GENERATE_HOME_CHANNELS.openWithPaths, paths)
  },
  async openWithGroup(group) {
    await ipcRenderer.invoke(GENERATE_HOME_CHANNELS.openWithGroup, group)
  },
}
contextBridge.exposeInMainWorld('aiOfficeGenerate', generateHomeApi)

// Home's entry into the PDF tools window
const pdfToolsHomeApi: PdfToolsHomeApi = {
  async open() {
    await ipcRenderer.invoke(PDF_TOOLS_HOME_CHANNELS.open)
  },
}
contextBridge.exposeInMainWorld('aiOfficePdfToolsHome', pdfToolsHomeApi)
// Home's entry point into the agent window (decision 0032); the window has its own preload
contextBridge.exposeInMainWorld('aiOfficeAgent', {
  async open() {
    await ipcRenderer.invoke(AGENT_HOME_OPEN_CHANNEL)
  },
})

const quickLookHomeApi: QuickLookHomeApi = {
  async preview(path: string) {
    if (typeof path !== 'string' || !path.trim()) {
      return {
        ok: false,
        path: '',
        name: '',
        ext: '',
        family: 'unsupported',
        sizeBytes: 0,
        mtimeMs: 0,
        truncated: false,
        error: 'unreadable',
      }
    }
    const result = (await ipcRenderer.invoke(
      QUICK_LOOK_HOME_CHANNELS.preview,
      path,
    )) as QuickLookPayload | null
    return (
      result ?? {
        ok: false,
        path,
        name: path,
        ext: '',
        family: 'unsupported',
        sizeBytes: 0,
        mtimeMs: 0,
        truncated: false,
        error: 'unreadable',
      }
    )
  },
  async getSettings() {
    const raw = await ipcRenderer.invoke(QUICK_LOOK_HOME_CHANNELS.getSettings)
    return normalizeQuickLookSettings(raw)
  },
  async setSettings(settings: Partial<QuickLookSettings>) {
    const raw = await ipcRenderer.invoke(QUICK_LOOK_HOME_CHANNELS.setSettings, settings)
    return normalizeQuickLookSettings(raw)
  },
}
contextBridge.exposeInMainWorld('aiOfficeQuickLookHome', quickLookHomeApi)

// Which new-document entries home lists (Settings → General)
const homeKindsApi: HomeKindsApi = {
  async get() {
    return normalizeHomeKinds(await ipcRenderer.invoke(HOME_KINDS_CHANNELS.get))
  },
  async set(settings: HomeKindsSettings) {
    return normalizeHomeKinds(await ipcRenderer.invoke(HOME_KINDS_CHANNELS.set, settings))
  },
  onChanged(handler) {
    const listener = (_event: IpcRendererEvent, raw: unknown) => handler(normalizeHomeKinds(raw))
    ipcRenderer.on(HOME_KINDS_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(HOME_KINDS_CHANNELS.changed, listener)
  },
}
contextBridge.exposeInMainWorld('aiOfficeHomeKinds', homeKindsApi)

// Where to get the phone app (decision 0231): home card and Settings → About row
const mobileStoreApi: MobileStoreApi = {
  async get() {
    return normalizeMobileStoreState(await ipcRenderer.invoke(MOBILE_STORE_CHANNELS.get))
  },
  async open(store) {
    await ipcRenderer.invoke(MOBILE_STORE_CHANNELS.open, store)
  },
  async dismiss() {
    await ipcRenderer.invoke(MOBILE_STORE_CHANNELS.dismiss)
  },
}
contextBridge.exposeInMainWorld('aiOfficeMobileStore', mobileStoreApi)

// The video editor as an add-on (decision 0254): Settings → Editors and AI
const videoAddonApi: VideoAddonApi = {
  get: () => ipcRenderer.invoke(VIDEO_ADDON_CHANNELS.get),
  add: () => ipcRenderer.invoke(VIDEO_ADDON_CHANNELS.add),
  addFile: () => ipcRenderer.invoke(VIDEO_ADDON_CHANNELS.addFile),
  cancel: () => ipcRenderer.invoke(VIDEO_ADDON_CHANNELS.cancel),
  remove: () => ipcRenderer.invoke(VIDEO_ADDON_CHANNELS.remove),
  onChange(handler) {
    const listener = (_event: IpcRendererEvent, state: VideoAddonState) => handler(state)
    ipcRenderer.on(VIDEO_ADDON_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(VIDEO_ADDON_CHANNELS.changed, listener)
  },
}
contextBridge.exposeInMainWorld('aiOfficeVideoAddon', videoAddonApi)

// Which editors are on and whether AI is on; the running AI job count and "stop all"
// (EditorChoiceApi in ../shared/editor-choice)
// Solar Free: where it stands and the person's own Upstage key, for the model chip and the AI pane
contextBridge.exposeInMainWorld(FREE_SOLAR_BRIDGE_KEY, freeSolarBridge())
contextBridge.exposeInMainWorld(APP_CHOICE_BRIDGE_KEY, appChoiceBridge())

// Home's launch recovery list (crash recovery spec 6): the rows the main
// process asks about at launch, and the user's choices back
const recoveryListApi: RecoveryListApi = {
  getLaunchRecoveryList: () =>
    ipcRenderer.invoke(RECOVERY_LIST_CHANNELS.get) as Promise<RecoveryListItem[] | null>,
  submitLaunchRecovery: (result: RecoveryListResult) =>
    ipcRenderer.invoke(RECOVERY_LIST_CHANNELS.submit, result) as Promise<void>,
}
contextBridge.exposeInMainWorld('aiOfficeRecovery', recoveryListApi)
contextBridge.exposeInMainWorld(VERSION_TIMELINE_BRIDGE_KEY, versionTimelineBridge())
contextBridge.exposeInMainWorld('aiOfficeDiagnostics', {
  preview: () => ipcRenderer.invoke('diagnostics:preview'),
  saveZip: () => ipcRenderer.invoke('diagnostics:save-zip'),
})

// open documents dragged from the OS anywhere over Home or the tab strip
installDropOpenBridge({ pictures: true })
