/** Browser-safe settings surface. Keep Node-backed transports out of renderer bundles. */
export type {
  AiCustomEndpoint,
  AiLocalModelProfile,
  AiLocalValueSource,
  AiProviderConfig,
  AiProviderId,
  AiProviderMeta,
  AiSettings,
  CodexModelCatalog,
  AiAnalysisProviderSelection,
  AiImageProviderSelection,
  AiMediaKeyProviderId,
  AiProviderSelection,
  AiReadUrlSettings,
  AiRunErrorKind,
  AiSubscriptionCliId,
  AiSubscriptionLoginFailure,
  AiSubscriptionLoginFailureReason,
  AiSubscriptionLoginFailureStep,
  AiSubscriptionLoginMethod,
  AiSubscriptionSigningIn,
  AiSubscriptionModel,
  AiSubscriptionProviderId,
  AiSubscriptionState,
  AiSubscriptionStatus,
  AiSubscriptionStatuses,
  AiSubscriptionUsage,
  AiUsageWindow,
  AiVideoAnalysisProviderSelection,
} from './types'
export {
  AI_BATCH_SUBSCRIPTION_PROVIDERS,
  AI_BRAIN_SUBSCRIPTION_PROVIDERS,
  AI_AUTO_SUBSCRIPTION_PROVIDERS,
  AI_SUBSCRIPTION_PROVIDERS,
  isKeyProviderConfigured,
  isSubscriptionProvider,
  providerSelectionOf,
  chatOnlyProviderSelected,
  isChatOnlyProvider,
  selectAiProvider,
  subscriptionConnection,
  subscriptionOffIn,
  subscriptionStateOf,
} from './provider-selection'
export type {
  AiNotConnectedReason,
  AiProviderChoice,
  SelectAiProviderOptions,
} from './provider-selection'
export {
  DEFAULT_AI_ANALYSIS_PROVIDER,
  DEFAULT_AI_IMAGE_PROVIDER,
  DEFAULT_AI_PROVIDER_SELECTION,
  DEFAULT_AI_SEARCH_PROVIDER,
  DEFAULT_AI_VIDEO_ANALYSIS_PROVIDER,
  normalizeAiSettings,
} from './legacy-settings'
export {
  codexImageGenerationAvailable,
  configuredImageKeyProviders,
  imageProviderSelection,
  resolveImageBackend,
  setCodexImageGenerationAvailable,
} from './image-backend'
export type { AiImageBackend, AiImageBackendContext } from './image-backend'
export {
  AI_EFFORTS,
  CLAUDE_EFFORTS,
  aiEffortOf,
  aiEffortsOf,
  aiModelEffortOf,
  aiModelEffortsOf,
} from './effort'
export type { AiEffort, AiModelEffort } from './effort'
export { keyEffortBody, keyModelEffort, keyProviderEffort, takesKeyEffort } from './key-effort'
export { subscriptionConnectHelpUrl } from './connect-help'
export type { SubscriptionConnectHelpPath } from './connect-help'
export {
  SUBSCRIPTION_CHATGPT_USAGE_URL,
  SUBSCRIPTION_INSTALL_COMMANDS,
  SUBSCRIPTION_INSTALL_URLS,
  SUBSCRIPTION_IPC_CHANNELS,
  SUBSCRIPTION_MIN_VERSIONS,
  SUBSCRIPTION_UPDATE_COMMANDS,
  checkingSubscriptionStatus,
  checkingSubscriptionStatuses,
  isSubscriptionProviderId,
  offSubscriptionStatus,
  subscriptionLaunchResultOf,
  subscriptionMeteredResultOf,
  subscriptionOffResultOf,
  subscriptionNeedsUpdate,
  subscriptionStatusErrorKind,
  subscriptionLoginFailureOf,
  subscriptionStatusMapOf,
} from './subscription/contract'
export type {
  SubscriptionIpcChannel,
  SubscriptionIpcContract,
  SubscriptionLaunchFailure,
  SubscriptionLaunchResult,
  SubscriptionLoginMode,
  SubscriptionLoginRequest,
  SubscriptionMeteredRequest,
  SubscriptionMeteredResult,
  SubscriptionOffRequest,
  SubscriptionOffResult,
  SubscriptionProviderRequest,
  SubscriptionRecheckRequest,
  SubscriptionStatusErrorKind,
  SubscriptionStatusMap,
} from './subscription/contract'
export {
  AI_PROVIDERS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  AI_SUBSCRIPTION_NOTICE_VERSION,
  HEADLESS_SUBSCRIPTION_CONSENT_VERSION,
  LEGACY_NOTICE_VERSION_FOR_MIGRATION,
  MAX_MAX_OUTPUT_TOKENS,
  MIN_MAX_OUTPUT_TOKENS,
  clampMaxOutputTokens,
  headlessSubscriptionOn,
  withMigratedSubscriptionNoticeVersion,
} from './providers'
export {
  activeCustomEndpoint,
  customEndpointLabel,
  newCustomEndpointId,
  removeCustomEndpoint,
  resolveCustomEndpoints,
  selectCustomEndpoint,
  upsertCustomEndpoint,
} from './custom-endpoints'
export type { RemoveCustomEndpointOptions } from './custom-endpoints'
export {
  DEFAULT_LOCAL_CONTEXT_TOKENS,
  DEFAULT_LOCAL_TIMEOUT_MS,
  MAX_LOCAL_CONTEXT_TOKENS,
  MAX_LOCAL_MODEL_ID_LENGTH,
  MAX_LOCAL_MODEL_PROFILES,
  MAX_LOCAL_NOTES_LENGTH,
  MAX_LOCAL_TIMEOUT_MS,
  MIN_LOCAL_TIMEOUT_MS,
  localContextLimit,
  localContextTokensOf,
  localEndpointFieldsOf,
  localEndpointTimeoutMs,
  localModelCapabilities,
  localModelProfileOf,
  localModelProfilesOf,
  localTimeoutMsOf,
  localValueSourceOf,
  mergeLocalModelProfile,
} from './local-profile'
export type {
  AiLocalContextLimit,
  AiLocalEndpointFields,
  AiLocalModelCapabilities,
} from './local-profile'
export type {
  AiLocalDiscoveryErrorCode,
  AiLocalDiscoveryRequest,
  AiLocalDiscoveryResult,
  AiLocalInspection,
  AiLocalInspectionRequest,
  AiLocalInspectionResult,
  AiLocalModelSummary,
  AiLocalServerKind,
} from './local-models'
export type {
  AiLocalCheck,
  AiLocalCheckCode,
  AiLocalCheckStatus,
  AiLocalTestInput,
  AiLocalTestResult,
} from './local-test'
export { getProviderAdapter, modelLacksVision } from './registry'
export { keyModelIdsOf } from './key-models'
export {
  FREE_AI_IPC_CHANNELS,
  FREE_AI_KEY_PAGES,
  FREE_AI_PROVIDERS,
  GEMINI_FREE_MODEL,
  OPENROUTER_FREE_MODELS,
  freeAiConnectResultOf,
  freeAiConnected,
  freeAiQuotaOf,
  isFreeAiProvider,
  isOpenRouterFreeModel,
  keyProviderModels,
  withFreeAiConnection,
  withoutFreeAiConnection,
} from './free-ai'
export type {
  FreeAiConnectFailure,
  FreeAiConnectResult,
  FreeAiProviderId,
  FreeAiQuota,
} from './free-ai'
export { AI_MEDIA_PROVIDERS } from './media'
export { AI_SEARCH_PROVIDERS } from './search-settings'

// Free Solar: what the screens show and the IPC they use (no token here)
export {
  FREE_PARTNER_ACTIVE_BASE_URL,
  FREE_PARTNER_DATA_HEADER,
  FREE_PARTNER_DATA_HEADER_VALUE,
  FREE_PARTNER_ID,
  FREE_PARTNER_IPC_CHANNELS,
  FREE_PARTNER_NO_DATA_CONSENT,
  FREE_PARTNER_MOBILE_BASE_URL,
  FREE_PARTNER_MODEL_ID,
  FREE_PARTNER_OFF_STATUS,
  FREE_PARTNER_STOP_CODES,
  FREE_SOLAR_BRIDGE_KEY,
  FREE_SOLAR_NAME,
  UPSTAGE_KEY_PAGE,
  UPSTAGE_PRIVACY_URL,
  UPSTAGE_TERMS_URL,
  FREE_PARTNER_CONSENT_VERSION,
  nextFreePartnerDataConsent,
  freePartnerDataConsentInForce,
  freePartnerDataAllowed,
  freePartnerDataConsentOf,
  freePartnerEnableResultOf,
  freeSolarBridge,
  upstageKeyResultOf,
  withUpstageKey,
  withoutUpstageKey,
  freePartnerOn,
  freePartnerStatusOf,
  isFreePartnerStopCode,
} from './free-partner'
export type {
  FreePartnerDataConsent,
  StoredFreePartnerDataConsent,
  UpstagePage,
  FreePartnerEnableResult,
  FreePartnerProviderId,
  FreePartnerQuota,
  FreePartnerStatus,
  FreePartnerStopCode,
  FreeSolarBridge,
  UpstageKeyResult,
} from './free-partner'
