import { useEffect, useRef, useState } from 'react'
import {
  freeSolarBridge,
  isSubscriptionProvider,
  providerSelectionOf,
  type AiProviderId,
  type AiSettings,
  type AiSubscriptionProviderId,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider/browser'
import {
  aiFailedCheckProviders,
  aiConnectPromptChoice,
  aiFreeSolarOfferFits,
  aiHeldRequestStep,
  aiHoldReason,
  aiSendGate,
  changeStoredAiSettings,
  withAiContinueProvider,
  withAiFreeSolarOn,
  withAiSubscriptionNoticeSeen,
  type AiConnectPromptChoice,
  type AiHeldReason,
  type AiSendGate,
  type AiSettingsStore,
} from './ai-send-gate'

/** How long a request waits behind a status check that failed */
export const AI_FAILED_CHECK_HOLD_MS = 5 * 60_000

/** The composer of a chat panel, the same in every editor */
const COMPOSER = '.ai-composer textarea'

function composerText(): string {
  return document.querySelector<HTMLTextAreaElement>(COMPOSER)?.value ?? ''
}

/** A request waiting behind a failed check, with what must still be so when it starts */
interface ParkedRequest<R> {
  readonly request: R
  readonly selection: string
  /** whose check failed: an answer of these starts it, another connection does not */
  readonly providers: readonly AiSubscriptionProviderId[]
  readonly text: string
  readonly timer: ReturnType<typeof setTimeout>
}

export interface AiSendGateArgs<R, S extends AiSettings = AiSettings> {
  /** the AI settings as the app holds them; null until they are read */
  readonly settings: S | null | undefined
  /** the connection statuses; null until a first answer */
  readonly statuses: AiSubscriptionStatuses | null | undefined
  /** where the settings are stored: writes read the stored copy first */
  readonly store: AiSettingsStore<S>
  /**
   * Start a request that was held (the status check answered, or the notice
   * was acknowledged). It goes through the panel's own send path, which asks
   * `admit` again.
   */
  readonly start: (request: R) => void
  /** a send was answered by the connect prompt: a good moment to read the statuses again */
  readonly onNotConnected?: (() => void) | undefined
  /**
   * Keep a request that met a failed status check, and start it when the
   * connection answers after all (`AI_FAILED_CHECK_HOLD_MS`). For the chat
   * panels, whose request is the text in the composer: changing it, or choosing
   * another connection, lets the request go.
   */
  readonly holdOnCheckFailure?: boolean | undefined
  /**
   * open Settings › AI, for "Connect another AI" on the Solar Free question;
   * the window's Solar Free bridge opens it when absent
   */
  readonly openSettings?: (() => void) | undefined
  /** the panel wrote the settings: lets an app that keeps its own copy update it at once */
  readonly onSettingsSaved?: ((settings: S) => void) | undefined
  /**
   * Saved together with the first-connection acknowledgement. The PDF editor
   * uses it for its own sentence, which may already be due when the general
   * notice is shown there.
   */
  readonly acknowledgeNoticeExtra?: ((settings: S) => S) | undefined
}

export interface AiSendGateController<R, S extends AiSettings = AiSettings> {
  /** the gate for what is on screen */
  readonly gate: AiSendGate
  /** the settings the gate was decided on: the app's copy, or a change this panel just saved */
  readonly settings: S | null
  /** `choice` for <AiConnectPrompt>; null while the prompt is not shown */
  readonly connectChoice: AiConnectPromptChoice | null
  /** `attention` for <AiConnectPrompt>: counts the sends it answered */
  readonly connectAttention: number
  /** whether <AiFirstConnectionNotice> is shown */
  readonly noticeDue: boolean
  /**
   * Ask to send. True: send now. False: nothing goes out now and the composer
   * must keep its text — the request is held (a status check is still running,
   * or the first-connection notice is unread) and comes back through `start`,
   * or nothing can run and the connect prompt answers instead.
   */
  readonly admit: (request: R) => boolean
  /**
   * The same question for a message waiting in the queue. In front of a running
   * check or the notice it waits its turn (false, ask again); in front of "not
   * connected" `pauseQueue` is called, so nothing starts by itself after a sign-in.
   */
  readonly admitQueued: (pauseQueue: () => void) => boolean
  /** the gate right now, for callbacks that outlive a render */
  readonly peek: () => AiSendGate
  /** "Got it" on the first-connection notice: remember it, then start the held request */
  readonly acknowledgeNotice: () => void
  /**
   * "Continue with <provider>" on a blocked run: store that provider as the
   * selection, then run `rerun` (the last user message with its attachments).
   */
  readonly continueWith: (provider: AiProviderId, rerun: () => void) => void
  /** forget a held request (new chat, panel reset) */
  readonly reset: () => void
}

/**
 * The send gate of an AI panel, wired: holds a request while a status check
 * runs or the first-connection notice is unread, starts it when the way is
 * clear, refuses in front of "not connected", and writes the panel's settings
 * changes onto the stored settings. Every editor's panel uses this one hook, so
 * they all behave the same; see `ai-send-gate.ts` for the rules.
 */
export function useAiSendGate<R, S extends AiSettings = AiSettings>(
  args: AiSendGateArgs<R, S>,
): AiSendGateController<R, S> {
  const { settings, statuses } = args
  const argsRef = useRef(args)
  argsRef.current = args

  // A change this panel just saved applies at once; the app's own copy catches
  // up when the settings file is read again (its identity changes then).
  const savedRef = useRef<{ base: S | null | undefined; next: S } | null>(null)
  if (savedRef.current && savedRef.current.base !== settings) savedRef.current = null
  const live = savedRef.current?.next ?? settings ?? null
  const liveRef = useRef(live)
  liveRef.current = live
  const statusesRef = useRef(statuses)
  statusesRef.current = statuses
  const [, rerender] = useState(0)

  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  const heldRef = useRef<{ reason: AiHeldReason; request: R; text: string } | null>(null)
  const [requestHeld, setRequestHeld] = useState(false)
  const [connectAttention, setConnectAttention] = useState(0)

  const parkedRef = useRef<ParkedRequest<R> | null>(null)
  const [parked, setParked] = useState(false)
  const unpark = (): R | null => {
    const waiting = parkedRef.current
    if (!waiting) return null
    clearTimeout(waiting.timer)
    parkedRef.current = null
    setParked(false)
    return waiting.request
  }
  /** a request met "not connected": keep it when the check itself is what failed */
  const park = (request: R, text: string): void => {
    unpark()
    if (!argsRef.current.holdOnCheckFailure || !liveRef.current) return
    const providers = aiFailedCheckProviders(peek(), statusesRef.current)
    if (providers.length === 0 || composerText() !== text) return
    parkedRef.current = {
      request,
      selection: providerSelectionOf(liveRef.current),
      providers,
      text,
      timer: setTimeout(unpark, AI_FAILED_CHECK_HOLD_MS),
    }
    setParked(true)
  }
  useEffect(() => {
    if (!parked) return
    const onInput = (event: Event) => {
      if (event.target instanceof Element && event.target.matches(COMPOSER)) unpark()
    }
    document.addEventListener('input', onInput, true)
    return () => document.removeEventListener('input', onInput, true)
  }, [parked])
  useEffect(
    () => () => {
      if (parkedRef.current) clearTimeout(parkedRef.current.timer)
      parkedRef.current = null
    },
    [],
  )

  const gate = aiSendGate(live, statuses)
  const peek = (): AiSendGate => aiSendGate(liveRef.current, statusesRef.current)

  // The Solar Free question: only in a window that can turn it on, and only once
  // its status (a look inside the app, nothing sent out) says no policy keeps it off.
  const offerFits = aiFreeSolarOfferFits(gate, live, statuses)
  const [solarAllowed, setSolarAllowed] = useState(false)
  const [solarBusy, setSolarBusy] = useState(false)
  const [solarProblem, setSolarProblem] = useState<string | undefined>(undefined)
  /** a send is waiting for the answer: the question is on screen only then */
  const [solarAsked, setSolarAsked] = useState(false)
  const solarBusyRef = useRef(false)
  useEffect(() => {
    if (!offerFits) return
    const bridge = freeSolarBridge()
    if (!bridge) return
    let alive = true
    const read = (status: { policyOff?: true | undefined }) => {
      if (alive) setSolarAllowed(status.policyOff !== true)
    }
    void bridge.status().then(read)
    const off = bridge.onChanged(read)
    return () => {
      alive = false
      off()
    }
  }, [offerFits])
  const solarAllowedRef = useRef(false)
  solarAllowedRef.current = solarAllowed
  /** whether a send now meets the Solar Free question */
  const offerNow = (): boolean =>
    solarAllowedRef.current && aiFreeSolarOfferFits(peek(), liveRef.current, statusesRef.current)

  const refuse = () => {
    setConnectAttention((n) => n + 1)
    argsRef.current.onNotConnected?.()
  }

  const admit = (request: R): boolean => {
    const now = peek()
    if (offerNow()) {
      // held for the answer; the composer keeps its text, and nothing goes out yet
      unpark()
      heldRef.current = { reason: 'solar', request, text: composerText() }
      setRequestHeld(true)
      setSolarAsked(true)
      setSolarProblem(undefined)
      setConnectAttention((n) => n + 1)
      return false
    }
    const reason = aiHoldReason(now)
    heldRef.current = reason ? { reason, request, text: composerText() } : null
    setRequestHeld(reason !== null)
    setSolarAsked(false)
    if (now.kind === 'connect') {
      park(request, composerText())
      refuse()
    } else unpark()
    return now.kind === 'run'
  }

  const admitQueued = (pauseQueue: () => void): boolean => {
    const now = peek()
    if (now.kind === 'connect') {
      pauseQueue()
      refuse()
    }
    return now.kind === 'run'
  }

  // The gate moved: start the request that waited in front of it, or drop it.
  useEffect(() => {
    const held = heldRef.current
    if (!held) return
    if (held.reason === 'solar') {
      // the question answers it; another way to run (a sign-in meanwhile) lets it go
      if (aiFreeSolarOfferFits(gate, liveRef.current, statusesRef.current)) return
      if (solarBusyRef.current) return
      heldRef.current = null
      setRequestHeld(false)
      setSolarAsked(false)
      return
    }
    const step = aiHeldRequestStep(held.reason, gate)
    if (step.action === 'keep') {
      held.reason = step.reason
      return
    }
    heldRef.current = null
    setRequestHeld(false)
    if (step.action === 'start') argsRef.current.start(held.request)
    // the check answered "not connected": the prompt takes over, in view
    else if (gate.kind === 'connect') {
      park(held.request, held.text)
      refuse()
    }
    // only a move of the gate matters: the request and the callbacks are read from refs
  }, [gate.kind])

  // The failed check was followed by an answer: start what waited behind it, or let it go.
  // A connection that answers as metered, or one chosen since, was not what was asked for.
  useEffect(() => {
    const waiting = parkedRef.current
    if (!waiting || gate.kind === 'checking') return
    if (aiFailedCheckProviders(gate, statuses).length > 0) {
      if (live && providerSelectionOf(live) !== waiting.selection) unpark()
      return
    }
    const same =
      live !== null &&
      providerSelectionOf(live) === waiting.selection &&
      composerText() === waiting.text
    unpark()
    if (!same || gate.kind === 'connect' || gate.choice.metered) return
    const { provider } = gate.choice
    if (isSubscriptionProvider(provider) && waiting.providers.includes(provider)) {
      argsRef.current.start(waiting.request)
    }
  }, [gate.kind, live, statuses])

  const apply = (next: S) => {
    savedRef.current = { base: argsRef.current.settings, next }
    liveRef.current = next
    if (aliveRef.current) rerender((n) => n + 1)
  }

  /** Write a change onto the stored settings; the panel shows it at once */
  const saveChange = async (change: (latest: S) => S): Promise<S | null> => {
    const known = liveRef.current
    if (known) apply(change(known))
    const next = await changeStoredAiSettings(argsRef.current.store, change, known)
    if (!next || !aliveRef.current) return null
    apply(next)
    argsRef.current.onSettingsSaved?.(next)
    return next
  }

  const acknowledgeNotice = () => {
    // taken before the save moves the gate, so only this acknowledgement starts it
    const held = heldRef.current
    heldRef.current = null
    setRequestHeld(false)
    void saveChange((latest) => {
      const seen = withAiSubscriptionNoticeSeen(latest)
      return argsRef.current.acknowledgeNoticeExtra?.(seen) ?? seen
    }).then((saved) => {
      if (saved && held) argsRef.current.start(held.request)
    })
  }

  const continueWith = (provider: AiProviderId, rerun: () => void) => {
    void saveChange((latest) => withAiContinueProvider(latest, provider)).then((saved) => {
      if (saved) rerun()
    })
  }

  /** "Send with Solar Free": turn it on as Settings does, then send the held request */
  const sendWithSolar = () => {
    const bridge = freeSolarBridge()
    if (!bridge || solarBusyRef.current) return
    solarBusyRef.current = true
    setSolarBusy(true)
    setSolarProblem(undefined)
    void bridge
      .enable()
      .then(async (result) => {
        if (!result.ok) {
          if (aliveRef.current) setSolarProblem(result.code)
          return
        }
        // taken before the save moves the gate, so only this press starts it
        const held = heldRef.current
        heldRef.current = null
        setRequestHeld(false)
        setSolarAsked(false)
        const saved = await saveChange(withAiFreeSolarOn)
        if (saved && held) argsRef.current.start(held.request)
      })
      .finally(() => {
        solarBusyRef.current = false
        if (aliveRef.current) setSolarBusy(false)
      })
  }
  const openOtherAi = () => {
    heldRef.current = null
    setRequestHeld(false)
    setSolarAsked(false)
    const open = argsRef.current.openSettings
    if (open) open()
    else void freeSolarBridge()?.openSettings()
  }

  const reset = () => {
    heldRef.current = null
    setRequestHeld(false)
    setSolarAsked(false)
    unpark()
  }

  const promptChoice = aiConnectPromptChoice(gate, requestHeld || parked)
  const offerShown =
    promptChoice !== null &&
    solarAsked &&
    solarAllowed &&
    offerFits &&
    freeSolarBridge() !== undefined
  return {
    gate,
    settings: live,
    connectChoice:
      promptChoice && offerShown
        ? {
            ...promptChoice,
            freeSolarOffer: {
              busy: solarBusy,
              problem: solarProblem,
              onSend: sendWithSolar,
              onOther: openOtherAi,
            },
          }
        : promptChoice,
    connectAttention,
    noticeDue: gate.kind === 'notice',
    admit,
    admitQueued,
    peek,
    acknowledgeNotice,
    continueWith,
    reset,
  }
}
