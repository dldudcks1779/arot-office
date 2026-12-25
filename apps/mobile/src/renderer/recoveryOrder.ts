import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'

/** What writes a recovery copy; the spreadsheet editor has a command of its own. */
const WRITES = new Set(['mobile_recovery_write', 'mobile_sheets_write_recovery'])
const DISCARD = 'mobile_recovery_discard'
/** What writes a document. These delete its recovery copy on the native side. */
const SAVES = new Set(['mobile_save_file_bytes', 'mobile_sheets_save_to_original'])
const SAVES_AS = new Set(['mobile_save_as_file_bytes', 'mobile_sheets_save_as'])
/** Stands for every document: a save whose document is not known. */
const ANY = ''

type KnownSession = Pick<MobileDocSession, 'sessionId' | 'docKey'>

export interface OrderedRecovery {
  /** The client whose recovery copies and saves come in the order they were asked for. */
  readonly client: MobileClient
  /**
   * Makes the recovery copy of a document, one at a time for each `key`. A copy that was begun
   * before a save or a deletion of that document is not written after it.
   */
  copy(key: unknown, docKey: string, make: () => Promise<void>): Promise<void>
  /** Tells which document the saves of a session are of. */
  know(session: KnownSession): void
}

/**
 * Every editor's recovery copies go through here: a copy that is on its way cannot bring back what
 * a save or the person deleted.
 */
export function orderRecovery(client: MobileClient): OrderedRecovery {
  const last = new Map<string, Promise<unknown>>()
  /** Saves and deletions are numbered; a copy is as old as the number it was begun at. */
  let now = 0
  const begunAt = new Map<string, number>()
  /** A copy of the document that is older than this is out of date. */
  const outdated = new Map<string, number>()
  const making = new Map<unknown, { again: boolean; done: Promise<void> }>()
  const docKeyOf = new Map<string, string>()
  const saving = new Map<string, Set<Promise<unknown>>>()

  const inTurn = <T>(docKey: string, run: () => Promise<T>): Promise<T> => {
    const work = (last.get(docKey) ?? Promise.resolve()).then(run, run)
    last.set(docKey, work)
    const done = () => {
      if (last.get(docKey) === work) last.delete(docKey)
    }
    work.then(done, done)
    return work
  }
  const savesOf = (docKey: string) => [...(saving.get(docKey) ?? []), ...(saving.get(ANY) ?? [])]
  const write = async <T>(docKey: string, run: () => Promise<T>): Promise<T> => {
    const begun = begunAt.get(docKey) ?? now
    // its document is written, and its copy deleted then
    for (let saves = savesOf(docKey); saves.length > 0; saves = savesOf(docKey)) {
      await Promise.allSettled(saves)
    }
    if (begun < Math.max(outdated.get(docKey) ?? 0, outdated.get(ANY) ?? 0)) {
      throw new Error('the recovery copy is out of date')
    }
    return inTurn(docKey, run)
  }
  const discard = <T>(docKey: string, run: () => Promise<T>): Promise<T> => {
    outdated.set(docKey, ++now)
    return inTurn(docKey, run)
  }
  const writesOf = (docKey: string) =>
    docKey === ANY ? [...last.values()] : [last.get(docKey)].filter((work) => work !== undefined)
  const save = <T>(sessionId: unknown, run: () => Promise<T>): Promise<T> => {
    const docKey = docKeyOf.get(String(sessionId)) ?? ANY
    const begun = ++now
    const work = (async () => {
      // a write that is on its way would end after the save deleted the copy
      const writes = writesOf(docKey)
      if (writes.length > 0) await Promise.allSettled(writes)
      const result = await run()
      outdated.set(docKey, Math.max(outdated.get(docKey) ?? 0, begun))
      return result
    })()
    const saves = saving.get(docKey) ?? new Set()
    saving.set(docKey, saves.add(work))
    const done = () => {
      saves.delete(work)
      if (saves.size === 0 && saving.get(docKey) === saves) saving.delete(docKey)
    }
    work.then(done, done)
    return work
  }
  /**
   * The file picker may stay open for long, with the app behind it: copies are written meanwhile.
   * They are under the name the document had, so none stays after it.
   */
  const saveAs = async (
    sessionId: unknown,
    run: () => Promise<MobileDocSession>,
  ): Promise<MobileDocSession> => {
    const docKey = docKeyOf.get(String(sessionId)) ?? ANY
    const writes = writesOf(docKey)
    if (writes.length > 0) await Promise.allSettled(writes)
    const session = await run()
    if (session?.docKey) know(session)
    outdated.set(docKey, ++now)
    if (last.has(docKey) && session?.docKey !== docKey) {
      void inTurn(docKey, () => client.recoveryDiscard(docKey)).catch(() => {})
    }
    return session
  }
  const know = (session: KnownSession) => {
    docKeyOf.set(session.sessionId, session.docKey)
  }

  const { transport } = client
  return {
    client: {
      ...client,
      ...(transport
        ? {
            transport: {
              listen: (event, handler) => transport.listen(event, handler),
              invoke: <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
                const run = () => transport.invoke<T>(command, args)
                const docKey = typeof args?.docKey === 'string' ? args.docKey : null
                if (docKey !== null && WRITES.has(command)) return write(docKey, run)
                if (docKey !== null && command === DISCARD) return discard(docKey, run)
                if (SAVES.has(command)) return save(args?.sessionId, run)
                if (!SAVES_AS.has(command)) return run()
                return saveAs(
                  args?.sessionId,
                  () => run() as Promise<MobileDocSession>,
                ) as Promise<T>
              },
            },
          }
        : {}),
      recoveryWrite: (params) => write(params.docKey, () => client.recoveryWrite(params)),
      recoveryDiscard: (docKey) => discard(docKey, () => client.recoveryDiscard(docKey)),
      saveFileBytes: (...args) => save(args[0], () => client.saveFileBytes(...args)),
      saveAsFileBytes: (...args) =>
        saveAs(args[0].sessionId, () => client.saveAsFileBytes(...args)),
    },
    know,
    copy(key, docKey, make) {
      const underWay = making.get(key)
      if (underWay) {
        underWay.again = true
        return underWay.done
      }
      const entry = { again: true, done: Promise.resolve() }
      making.set(key, entry)
      entry.done = (async () => {
        try {
          while (entry.again) {
            entry.again = false
            begunAt.set(docKey, now)
            // no copy this time when it fails
            await make().catch(() => {})
          }
        } finally {
          making.delete(key)
          begunAt.delete(docKey)
        }
      })()
      return entry.done
    },
  }
}
