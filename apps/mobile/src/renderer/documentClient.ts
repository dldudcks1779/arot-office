import { MobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'

/** Save As: the native side takes the new file for the open document when it ends. */
const SAVE_AS = new Set(['mobile_save_as_file_bytes', 'mobile_sheets_save_as'])

/** One opened document's say over Save As. */
export interface DocumentLease {
  /** The document was closed or replaced. */
  ended: boolean
}

/**
 * The client of one opened document. A Save As under way is in `running` until it ends: another
 * document that opened meanwhile would lose its place on the native side. One asked for after the
 * document was left does not begin, and one that ends after it has no result.
 */
export function documentClient(
  client: MobileClient,
  lease: DocumentLease,
  running: Set<Promise<unknown>>,
): MobileClient {
  const checkOpen = () => {
    if (!lease.ended) return
    throw new MobileCommandError({
      code: 'USER_CANCELLED',
      messageKey: 'mobile.save.closed',
      detail: 'the document was closed',
    })
  }
  const saveAs = async <T>(run: () => Promise<T>): Promise<T> => {
    checkOpen()
    const work = run()
    running.add(work)
    const done = () => void running.delete(work)
    work.then(done, done)
    const result = await work
    checkOpen()
    return result
  }
  const { transport } = client
  return {
    ...client,
    ...(transport
      ? {
          transport: {
            listen: (event, handler) => transport.listen(event, handler),
            invoke: <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
              const run = () => transport.invoke<T>(command, args)
              return SAVE_AS.has(command) ? saveAs(run) : run()
            },
          },
        }
      : {}),
    saveAsFileBytes: (...args) => saveAs(() => client.saveAsFileBytes(...args)),
  }
}
