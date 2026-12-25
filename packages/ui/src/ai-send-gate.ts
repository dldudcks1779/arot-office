/**
 * The one send gate behind every AI panel: what pressing send does, from the
 * stored settings and the connection statuses, and what becomes of a request
 * that had to wait. Pure and free of React, so the six editors decide the same
 * way and each can test its own wiring against it.
 *
 * The rules:
 * - a status check has not answered yet → the request is held and starts by
 *   itself as soon as a provider can run;
 * - no provider can run → nothing is sent, the composer keeps its text, the
 *   connect prompt is shown. Nothing starts later on its own: a sign-in can
 *   take minutes, and a run must be asked for again after it;
 * - the status check itself failed (no answer, not "signed out") → the prompt is
 *   shown, and a chat panel keeps the request for a short while: it starts when
 *   the connection answers after all, unless the composer was changed since or
 *   another connection was chosen;
 * - a subscription is about to be used for the first time → the first-connection
 *   notice comes first and the request is held until it is acknowledged;
 * - nothing at all is set up (`auto`, no AI found, Solar Free never turned on or
 *   off) → instead of the connect prompt the panel asks once whether to send
 *   with Solar Free. The request is held; only the press turns it on (the token
 *   is asked for then, nothing earlier) and sends that same request.
 */
import {
  AI_SUBSCRIPTION_NOTICE_VERSION,
  AI_AUTO_SUBSCRIPTION_PROVIDERS,
  FREE_PARTNER_ID,
  freePartnerOn,
  isSubscriptionProvider,
  providerSelectionOf,
  selectAiProvider,
  subscriptionStateOf,
  subscriptionStatusErrorKind,
  type AiProviderChoice,
  type AiProviderId,
  type AiSettings,
  type AiSubscriptionProviderId,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'
import { withAiProviderSelection } from './ai-model-picker-options'

type ConnectedChoice = Extract<AiProviderChoice, { connected: true }>
type NotConnectedChoice = Extract<AiProviderChoice, { connected: false }>

/**
 * The one question in place of the connect prompt when nothing is set up:
 * send with Solar Free? `onSend` turns it on and sends the held request.
 */
export interface AiFreeSolarOffer {
  /** turning on is under way */
  readonly busy: boolean
  /** why the last press did not turn it on (a stop code of the service) */
  readonly problem?: string | undefined
  readonly onSend: () => void
  /** "Connect another AI": Settings › AI */
  readonly onOther: () => void
}

/** The choice the connect prompt shows; `requestHeld` when a request starts once it connects */
export type AiConnectPromptChoice = NotConnectedChoice & {
  readonly requestHeld?: boolean | undefined
  /** present when the prompt is the Solar Free question instead */
  readonly freeSolarOffer?: AiFreeSolarOffer | undefined
}

/** The part of the settings the gate reads */
export type AiSendGateSettings = Pick<
  AiSettings,
  | 'provider'
  | 'providers'
  | 'meteredAccepted'
  | 'subscriptionNoticeSeen'
  | 'subscriptionNoticeVersion'
  | 'freePartnerOn'
>

export type AiSendGate =
  /** a provider can run: the request goes out */
  | { readonly kind: 'run'; readonly choice: ConnectedChoice }
  /**
   * the settings or a status check have not answered yet: the request waits.
   * `choice` is what the connect prompt would show meanwhile (absent until the
   * settings are read).
   */
  | { readonly kind: 'checking'; readonly choice?: NotConnectedChoice | undefined }
  /** a subscription is about to be used for the first time: its notice comes first */
  | {
      readonly kind: 'notice'
      readonly provider: AiSubscriptionProviderId
      readonly choice: ConnectedChoice
    }
  /** nothing can run: the connect prompt is shown and nothing is sent */
  | { readonly kind: 'connect'; readonly choice: NotConnectedChoice }

/**
 * A status check that has not reported yet may still turn "not connected" into
 * "connected": the selected subscription is being checked, or under `auto` one
 * of them is (a missing CLI status reads as `checking`). An unfinished key
 * provider waits for no check.
 */
function connectionStillChecking(
  choice: NotConnectedChoice,
  statuses: AiSubscriptionStatuses,
): boolean {
  if (choice.reason === 'checking') return true
  // the first check failed and the second is under way: what is shown is the failure
  if (choice.reason === 'error' && choice.provider) {
    return isSubscriptionProvider(choice.provider) && statuses[choice.provider]?.rechecking === true
  }
  if (choice.reason !== 'no-subscription') return false
  return AI_AUTO_SUBSCRIPTION_PROVIDERS.some(
    (id) => subscriptionStateOf(statuses, id) === 'checking' || statuses[id]?.rechecking === true,
  )
}

/**
 * The subscriptions whose status check got no answer, when that is why nothing
 * can run: a later check may well get one. Empty for every other "not
 * connected", which needs the user to do something first.
 */
export function aiFailedCheckProviders(
  gate: AiSendGate,
  statuses: AiSubscriptionStatuses | null | undefined,
): AiSubscriptionProviderId[] {
  if (gate.kind !== 'connect') return []
  const { provider, reason } = gate.choice
  const asked =
    reason === 'error' && provider && isSubscriptionProvider(provider)
      ? [provider]
      : reason === 'no-subscription'
        ? AI_AUTO_SUBSCRIPTION_PROVIDERS
        : []
  return asked.filter((id) => {
    const status = statuses?.[id]
    const kind = status ? subscriptionStatusErrorKind(status) : null
    return kind !== null && kind !== 'needs-update'
  })
}

/** The current wording of the first-connection notice: version 2 added the PDF sentence */
export { AI_SUBSCRIPTION_NOTICE_VERSION }

/**
 * The notice version these settings acknowledge. A file written before the
 * version existed carries only `subscriptionNoticeSeen`; that acknowledged
 * version 1, so those users see the added PDF sentence once.
 */
export function aiSubscriptionNoticeVersion(
  settings: Pick<AiSettings, 'subscriptionNoticeSeen' | 'subscriptionNoticeVersion'>,
): number {
  const version = settings.subscriptionNoticeVersion
  const seen = settings.subscriptionNoticeSeen === true
  // an unnormalised object from an older caller: the boolean means "seen",
  // and a zero next to it is the default object, not a stored version
  if (seen && (typeof version !== 'number' || !Number.isInteger(version) || version <= 0)) {
    return AI_SUBSCRIPTION_NOTICE_VERSION
  }
  if (typeof version === 'number' && Number.isInteger(version) && version >= 0) {
    return Math.min(version, AI_SUBSCRIPTION_NOTICE_VERSION)
  }
  return seen ? AI_SUBSCRIPTION_NOTICE_VERSION : 0
}

/** Whether the first-connection notice should be shown (again) for these settings */
export function aiSubscriptionNoticeDue(
  settings:
    Pick<AiSettings, 'subscriptionNoticeSeen' | 'subscriptionNoticeVersion'> | null | undefined,
): boolean {
  if (!settings) return false
  return aiSubscriptionNoticeVersion(settings) < AI_SUBSCRIPTION_NOTICE_VERSION
}

/** The gate for the current settings and statuses; either one still unread is `checking` */
export function aiSendGate(
  settings: AiSendGateSettings | null | undefined,
  statuses: AiSubscriptionStatuses | null | undefined,
): AiSendGate {
  if (!settings) return { kind: 'checking' }
  const known = statuses ?? {}
  const choice = selectAiProvider(settings, known)
  if (!choice.connected) {
    return connectionStillChecking(choice, known)
      ? { kind: 'checking', choice }
      : { kind: 'connect', choice }
  }
  if (isSubscriptionProvider(choice.provider) && aiSubscriptionNoticeDue(settings)) {
    return { kind: 'notice', provider: choice.provider, choice }
  }
  return { kind: 'run', choice }
}

/**
 * Whether "nothing can run" here is the case for the Solar Free question: the
 * selection is `auto`, no AI was found (not a check that failed, which may
 * still answer), and Solar Free is not on. Whether a policy allows it and the
 * window can turn it on is the panel's to add (`useAiSendGate`).
 */
export function aiFreeSolarOfferFits(
  gate: AiSendGate,
  settings: AiSendGateSettings | null | undefined,
  statuses: AiSubscriptionStatuses | null | undefined,
): boolean {
  if (gate.kind !== 'connect' || !settings) return false
  if (gate.choice.reason !== 'no-subscription') return false
  if (providerSelectionOf(settings) !== 'auto' || freePartnerOn(settings)) return false
  return aiFailedCheckProviders(gate, statuses).length === 0
}

/** The settings once Solar Free was turned on from the panel: on, and the selection */
export function withAiFreeSolarOn<S extends AiSettings>(settings: S): S {
  return { ...withAiContinueProvider(settings, FREE_PARTNER_ID), freePartnerOn: true }
}

/**
 * Why a request is being held: until the status check answers, until the
 * notice is acknowledged, or until the Solar Free question is answered
 */
export type AiHeldReason = 'checking' | 'notice' | 'solar'

/** Why a request made in front of this gate is held; null when it is not (it runs, or the connect prompt answers it) */
export function aiHoldReason(gate: AiSendGate): AiHeldReason | null {
  return gate.kind === 'checking' || gate.kind === 'notice' ? gate.kind : null
}

export type AiHeldRequestStep =
  /** a provider can run now: send the held request */
  | { readonly action: 'start' }
  | { readonly action: 'keep'; readonly reason: AiHeldReason }
  /** nothing is sent; the composer still has the text */
  | { readonly action: 'drop' }

/**
 * What becomes of a held request each time the gate is looked at again.
 *
 * Held for the status check: it starts once a provider can run, moves behind
 * the notice when the answer is a subscription not used before, and is dropped
 * when the answer is "not connected".
 *
 * Held for the notice: only acknowledging it starts the request, and the panel
 * does that itself (it takes the request before it saves the acknowledgement).
 * So a gate that left `notice` while the request is still here was left some
 * other way — another provider picked, the connection lost — and the request
 * is dropped.
 */
export function aiHeldRequestStep(held: AiHeldReason, gate: AiSendGate): AiHeldRequestStep {
  if (gate.kind === 'notice') return { action: 'keep', reason: 'notice' }
  if (held === 'notice') return { action: 'drop' }
  if (gate.kind === 'checking') return { action: 'keep', reason: 'checking' }
  return gate.kind === 'run' ? { action: 'start' } : { action: 'drop' }
}

/**
 * The choice to hand the connect prompt, or null when it is not on screen.
 * Shown whenever nothing can run; during a status check only while a request
 * is waiting for the answer, so it does not flash up at every start.
 */
export function aiConnectPromptChoice(
  gate: AiSendGate,
  requestHeld: boolean,
): AiConnectPromptChoice | null {
  if (gate.kind === 'connect') {
    return requestHeld ? { ...gate.choice, requestHeld: true } : gate.choice
  }
  if (gate.kind === 'checking' && requestHeld) return gate.choice ?? null
  return null
}

/** The settings after the first-connection notice was acknowledged */
export function withAiSubscriptionNoticeSeen<S extends AiSettings>(settings: S): S {
  return {
    ...settings,
    subscriptionNoticeSeen: true,
    subscriptionNoticeVersion: AI_SUBSCRIPTION_NOTICE_VERSION,
  }
}

/**
 * The settings after "continue with <provider>": that provider becomes the
 * stored selection (so the model picker shows it), on the model it last used
 * (an empty model is the CLI's own default).
 */
export function withAiContinueProvider<S extends AiSettings>(
  settings: S,
  provider: AiProviderId,
): S {
  return withAiProviderSelection(settings, {
    provider,
    model: settings.providers?.[provider]?.model ?? '',
  }) as S
}

/** Where the AI settings are stored, as every app's preload exposes it */
export interface AiSettingsStore<S extends AiSettings = AiSettings> {
  readonly getSettings: () => Promise<S | null | undefined>
  readonly setSettings: (settings: S) => Promise<unknown>
}

/**
 * A settings write from an AI panel (notice acknowledged, "continue with …").
 * The change is applied to what is stored right now, not to the copy the panel
 * holds: another window or the settings page may have written since, and
 * saving a stale copy would undo that. `known` is used only when the stored
 * settings cannot be read. Resolves to what was written, or null when there
 * was nothing to apply the change to; a failed write still resolves, so the
 * panel can go on with the change it asked for.
 */
export async function changeStoredAiSettings<S extends AiSettings>(
  store: AiSettingsStore<S>,
  change: (latest: S) => S,
  known?: S | null | undefined,
): Promise<S | null> {
  let latest: S | null | undefined
  try {
    latest = await store.getSettings()
  } catch {
    latest = undefined
  }
  const base = latest ?? known
  if (!base) return null
  const next = change(base)
  try {
    await store.setSettings(next)
  } catch {
    // the panel still shows the change; the next settings read tells what was kept
  }
  return next
}
