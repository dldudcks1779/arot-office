// Files other apps hand to this app (open with, share in). Owned by track T6: a single document goes
// the old way (App opens it in view mode); several files or a picture come as a batch that the app
// layer shows on its receive screen (spec 3.8).
import {
  isSharedText,
  readSharedText,
  takeIncoming,
  type IncomingBatch,
} from '@genoffice/mobile-bridge/home'
import {
  isMobileCommandError,
  type MobileClient,
  type MobileDocSession,
} from '@genoffice/mobile-bridge/transport'
import { documentOpenErrorKey } from '../editors/docx/read/errors'
import type { MobileStringKey } from '../i18n/strings'

const batches: IncomingBatch[] = []
/** Shared text taken from another app that is not open yet. */
const texts: IncomingBatch[] = []
const listeners = new Set<() => void>()

/**
 * What the first take (App's start-up check) found: still running, nothing, or a document that App
 * is opening. The app layer waits for it before showing the first-run guide, so the guide neither
 * covers a receive screen nor flashes before a received document opens.
 */
export type IncomingStartup = 'pending' | 'none' | 'document'
let startup: IncomingStartup = 'pending'

/** What the start-up take found (see `IncomingStartup`); listeners hear when it settles. */
export function incomingStartup(): IncomingStartup {
  return startup
}

function settleStartup(found: IncomingStartup): void {
  if (startup !== 'pending') return
  startup = found
  for (const listener of [...listeners]) listener()
}

/** Calls `listener` whenever a received batch waits for the receive screen or the start-up take settles. */
export function subscribeIncomingBatches(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The oldest received batch the receive screen has not shown yet (removed from the queue). */
export function takeQueuedIncomingBatch(): IncomingBatch | null {
  return batches.shift() ?? null
}

function queueBatch(batch: IncomingBatch): void {
  batches.push(batch)
  for (const listener of [...listeners]) listener()
}

/**
 * The next incoming document, or null. A waiting batch is taken first and queued for the receive
 * screen (it is not returned). A client without a transport (or a backend without the batch
 * command) skips that step. The document returned is recorded as received. Errors of the single
 * document path (e.g. the open gate's refusal) are thrown to App.
 */
export async function takeIncomingDocument(client: MobileClient): Promise<MobileDocSession | null> {
  if ((client as Partial<MobileClient>).transport) {
    try {
      const batch = await takeIncoming(client)
      if (batch && isSharedText(batch)) texts.push(batch)
      else if (batch && batch.entries.length > 0) queueBatch(batch)
    } catch {
      // no batch path here; the single document path below still runs
    }
  }
  let session: MobileDocSession | null
  try {
    session = await client.consumePendingOpenIntent()
  } catch (err) {
    settleStartup(texts.length > 0 ? 'document' : 'none')
    throw err
  }
  settleStartup(session || texts.length > 0 ? 'document' : 'none')
  return session
}

/** Name of the received document that is opening now, as far as this run took it. */
let openingName: string | null = null

function setOpeningName(name: string | null): void {
  openingName = name
  for (const listener of [...listeners]) listener()
}

/**
 * Name of the received document on its way to the screen, or null. Before the start-up take
 * settles this is the name the Android side announced (`__ieumIncomingPending`): a cold start
 * takes seconds, and an empty home in that time reads as a failed open.
 */
export function incomingOpeningName(): string | null {
  if (openingName !== null) return openingName
  if (startup !== 'pending' || typeof window === 'undefined') return null
  const hint = (window as { __ieumIncomingPending?: unknown }).__ieumIncomingPending
  return typeof hint === 'string' && hint ? hint : null
}

/** Calls `listener` whenever `incomingOpeningName` may have changed. */
export function subscribeIncomingOpening(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('ieum:incoming-pending', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('ieum:incoming-pending', listener)
  }
}

/** What to tell the user when a received document did not open; none when the user cancelled. */
export function incomingErrorKey(error: unknown): MobileStringKey | undefined {
  const known = documentOpenErrorKey(error)
  if (known) return known
  if (isMobileCommandError(error)) {
    if (error.code === 'USER_CANCELLED') return undefined
    // the sender shared the file without letting this app read it
    if (error.code === 'PERMISSION_DENIED') return 'incomingUnreadable'
  }
  return 'incomingOpenFailed'
}

let receiving: Promise<void> = Promise.resolve()

/**
 * Takes the next received document and opens it. Calls run one after another, so a file that
 * arrives while another one opens is not lost and two opens never overlap. Text shared without a
 * file opens as a new Markdown document that is not saved yet (`openText`).
 */
export function receiveIncomingDocument(
  client: MobileClient,
  open: (session: MobileDocSession) => Promise<unknown>,
  report: (key: MobileStringKey) => void,
  openText?: (text: { name: string; bytesBase64: string }) => Promise<unknown>,
): Promise<void> {
  const opening = async (run: () => Promise<void>) => {
    try {
      await run()
    } catch (err) {
      const key = incomingErrorKey(err)
      if (!key) return
      console.error('[incoming] the received document did not open', err)
      report(key)
    } finally {
      if (openingName !== null) setOpeningName(null)
    }
  }
  receiving = receiving.then(async () => {
    await opening(async () => {
      const session = await takeIncomingDocument(client)
      if (!session) return
      setOpeningName(session.name)
      await open(session)
    })
    for (let batch = texts.shift(); batch; batch = texts.shift()) {
      const shared = batch
      await opening(async () => {
        setOpeningName(shared.entries[0]!.name)
        await openText?.(await readSharedText(client, shared))
      })
    }
  })
  return receiving
}

/** App icon shortcut / quick action names delivered by native launch handlers. */
export type IncomingShortcutAction = 'scan'

let lastHandledShortcutSeq = 0

function readWindowPendingShortcut(): { action: IncomingShortcutAction; seq: number } | null {
  if (typeof window === 'undefined') return null
  const raw = (window as { __ieumPendingShortcut?: unknown }).__ieumPendingShortcut
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  if (record.action !== 'scan') return null
  const seq = typeof record.seq === 'number' && Number.isFinite(record.seq) ? record.seq : 0
  if (seq <= 0 || seq <= lastHandledShortcutSeq) return null
  return { action: 'scan', seq }
}

/** Takes and marks handled any waiting app-icon shortcut action, deduplicated by sequence id. */
export function takePendingShortcut(): IncomingShortcutAction | null {
  const pending = readWindowPendingShortcut()
  if (!pending) return null
  lastHandledShortcutSeq = pending.seq
  if (typeof window !== 'undefined') {
    delete (window as { __ieumPendingShortcut?: unknown }).__ieumPendingShortcut
  }
  return pending.action
}

/** Calls `listener` whenever native code announces an app-icon shortcut launch. */
export function subscribeIncomingShortcut(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onShortcut = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail
    if (detail && typeof detail === 'object') {
      const record = detail as Record<string, unknown>
      if (record.action === 'scan' && typeof record.seq === 'number') {
        ;(window as { __ieumPendingShortcut?: unknown }).__ieumPendingShortcut = {
          action: 'scan',
          seq: record.seq,
        }
      }
    }
    listener()
  }
  window.addEventListener('ieum:shortcut', onShortcut)
  return () => {
    window.removeEventListener('ieum:shortcut', onShortcut)
  }
}

/** Tests only: drops queued batches and forgets the start-up take. */
export function resetIncomingForTest(): void {
  batches.length = 0
  texts.length = 0
  startup = 'pending'
  openingName = null
  lastHandledShortcutSeq = 0
  receiving = Promise.resolve()
  if (typeof window !== 'undefined') {
    delete (window as { __ieumIncomingPending?: unknown }).__ieumIncomingPending
    delete (window as { __ieumPendingShortcut?: unknown }).__ieumPendingShortcut
  }
}
