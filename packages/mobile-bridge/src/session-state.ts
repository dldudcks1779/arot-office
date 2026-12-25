import type { MobileDocSession } from './transport'

export type UnsavedSwitchChoice = 'save' | 'discard' | 'cancel'

export interface ActiveDocState {
  readonly session: MobileDocSession
  readonly dirty: boolean
  readonly encrypted: boolean
  readonly distribution: boolean
  readonly trackingDropped: boolean
  readonly isUntitled: boolean
}

export interface SwitchOutcome {
  readonly switched: boolean
  readonly reason?: 'cancelled' | 'save-failed'
  readonly next?: ActiveDocState | null
}

export interface MobileSessionControllerHooks {
  readonly confirmUnsavedSwitch: (current: ActiveDocState) => Promise<UnsavedSwitchChoice>
  readonly saveCurrentDocument: (current: ActiveDocState) => Promise<boolean>
  readonly discardRecovery?: (docKey: string) => Promise<void>
  readonly onSessionChanged?: (next: ActiveDocState | null, prev: ActiveDocState | null) => void
  readonly onResetAiMemory?: (prevDocKey: string | null, nextDocKey: string | null) => void
}

export interface OpenLoadedSession {
  readonly session: MobileDocSession
  readonly encrypted?: boolean
  readonly distribution?: boolean
  readonly trackingDropped?: boolean
  readonly isUntitled?: boolean
}

export class MobileSessionController {
  private current: ActiveDocState | null = null
  /** Counts the documents opened and closed; a copy saved under another name is the same one. */
  private opening = 0
  private readonly hooks: MobileSessionControllerHooks

  constructor(hooks: MobileSessionControllerHooks) {
    this.hooks = hooks
  }

  getActive(): ActiveDocState | null {
    return this.current
  }

  markDirty(dirty: boolean): void {
    if (!this.current || this.current.dirty === dirty) return
    const prev = this.current
    this.current = { ...this.current, dirty }
    this.hooks.onSessionChanged?.(this.current, prev)
  }

  updateSessionMetadata(
    patch: Partial<Omit<ActiveDocState, 'session'>> & { session?: MobileDocSession },
  ): void {
    if (!this.current) return
    const prev = this.current
    const docKeyChanged = Boolean(patch.session && patch.session.docKey !== prev.session.docKey)
    this.current = {
      ...this.current,
      ...patch,
      session: patch.session ?? this.current.session,
    }
    if (docKeyChanged) {
      this.hooks.onResetAiMemory?.(prev.session.docKey, this.current.session.docKey)
    }
    this.hooks.onSessionChanged?.(this.current, prev)
  }

  private async resolveUnsavedBeforeRelease(): Promise<'proceed' | 'cancelled' | 'save-failed'> {
    const { opening } = this
    const begun = this.current
    if (!begun || !begun.dirty) return 'proceed'
    // Another document may have come in its place by the end of any wait: that one was not asked
    // about, and its recovery copy is its own.
    const replaced = () => this.opening !== opening
    const choice = await this.hooks.confirmUnsavedSwitch(begun)
    if (choice === 'cancel' || replaced()) return 'cancelled'
    if (choice === 'save') {
      const saved = await this.hooks.saveCurrentDocument(this.current ?? begun)
      if (replaced()) return 'cancelled'
      // not saved, or changed while it was written: that is not in the file
      if (!saved || this.current?.dirty) return 'save-failed'
    }
    await this.hooks.discardRecovery?.(begun.session.docKey)
    if (replaced()) return 'cancelled'
    // saved as a copy: the same document under another key
    const savedKey = this.current?.session.docKey ?? begun.session.docKey
    if (savedKey !== begun.session.docKey) {
      await this.hooks.discardRecovery?.(savedKey)
      if (replaced()) return 'cancelled'
    }
    // or changed while its recovery copy was removed; the change gets a new copy
    if (choice === 'save' && this.current?.dirty) return 'save-failed'
    return 'proceed'
  }

  /**
   * Switches the single active document slot after resolving any unsaved edits.
   * Never drops or clears the active session until the switch decision succeeds.
   */
  async switchTo(loader: () => Promise<OpenLoadedSession | null>): Promise<SwitchOutcome> {
    const gate = await this.resolveUnsavedBeforeRelease()
    if (gate === 'cancelled') return { switched: false, reason: 'cancelled' }
    if (gate === 'save-failed') return { switched: false, reason: 'save-failed' }

    const loaded = await loader()
    if (!loaded) return { switched: false, reason: 'cancelled' }

    const prev = this.current
    const next: ActiveDocState = {
      session: loaded.session,
      dirty: false,
      encrypted: loaded.encrypted ?? false,
      distribution: loaded.distribution ?? false,
      trackingDropped: loaded.trackingDropped ?? false,
      isUntitled:
        loaded.isUntitled ??
        (!loaded.session.writable && !loaded.session.ephemeral && !loaded.session.uriHint),
    }
    this.current = next
    this.opening += 1
    this.hooks.onResetAiMemory?.(prev?.session.docKey ?? null, next.session.docKey)
    this.hooks.onSessionChanged?.(next, prev)
    return { switched: true, next }
  }

  /** Routes an external Share-In / Open-With intent through the same unsaved switch guard. */
  async handleExternalOpenIntent(incoming: OpenLoadedSession): Promise<SwitchOutcome> {
    return this.switchTo(async () => incoming)
  }

  /**
   * Closes the active document back to Home after resolving unsaved edits. `mayClose` is asked last,
   * right before the document is let go: another one may have become the active one meanwhile.
   */
  async closeActive(mayClose?: () => boolean): Promise<SwitchOutcome> {
    if (!this.current) return { switched: true, next: null }
    const gate = await this.resolveUnsavedBeforeRelease()
    // closed while it was asked about
    const prev = this.current
    if (!prev) return { switched: true, next: null }
    if (gate === 'cancelled') return { switched: false, reason: 'cancelled' }
    if (gate === 'save-failed') return { switched: false, reason: 'save-failed' }
    if (mayClose && !mayClose()) return { switched: false, reason: 'cancelled' }

    this.current = null
    this.opening += 1
    this.hooks.onResetAiMemory?.(prev.session.docKey, null)
    this.hooks.onSessionChanged?.(null, prev)
    return { switched: true, next: null }
  }
}

export function createMobileSessionController(
  hooks: MobileSessionControllerHooks,
): MobileSessionController {
  return new MobileSessionController(hooks)
}
