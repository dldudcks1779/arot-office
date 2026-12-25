/**
 * The mobile stand-in for `packages/ai-provider/src/free-partner/pow.ts`. The
 * track build plugin (config/tracks/ai.ts) hands it to Solar Free's client in
 * place of PC's module, which searches on a Node worker thread with
 * `node:crypto`, neither of which a webview has.
 *
 * The phone's search runs in Rust (`mobile_free_solar_pow`): the runtime
 * (`../freeSolar.ts`) gives the client that as its `solvePow`, so the default
 * below is never the one used; it refuses rather than search on the webview's
 * only thread.
 */
import type { PowChallenge } from '../../../../../../packages/ai-provider/src/free-partner/pow-challenge'

export {
  PowExpiredError,
  leadingZeroBits,
  powChallengeOf,
  type PowChallenge,
} from '../../../../../../packages/ai-provider/src/free-partner/pow-challenge'

export function solvePowOffThread(_c: PowChallenge, _signal?: AbortSignal): Promise<string> {
  return Promise.reject(new Error('The proof of work runs in Rust on mobile.'))
}
