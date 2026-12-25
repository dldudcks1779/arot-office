/**
 * Solar Free (`upstage-free`, decision 0239) on the phone: the Rust commands
 * its client needs and the token store the client is given.
 *
 * PC's `FreePartnerClient` runs in the webview unchanged, but the install token
 * never reaches the webview. Rust's sealed relay takes the token out of the
 * `POST /v1/installs` answer, seals it, and hands the webview the placeholder
 * `__sealed__:upstage-free` in its place; on the way out it puts the token back
 * where the placeholder is (`Authorization: Bearer …`). So the "token" this
 * store reads and writes is always that placeholder, and the store only asks
 * Rust whether a sealed token for the base URL exists.
 */
import type { FreePartnerTokenStore } from '../../ai-provider/src/free-partner/token'
import type { PowChallenge } from '../../ai-provider/src/free-partner/pow-challenge'
import { sealedKeyOf } from './ai-bridge'
import { invokeMobileCommand, type MobileClient } from './transport'

export type MobileFreeSolarCommandClient = Pick<MobileClient, 'transport'>

export const FREE_SOLAR_PROVIDER_ID = 'upstage-free'

/** What the webview holds where the install token goes; Rust swaps it on the way out */
export const FREE_SOLAR_TOKEN_PLACEHOLDER = sealedKeyOf(FREE_SOLAR_PROVIDER_ID)

/** Whether Rust holds a sealed install token for `baseUrl` (a token of another base URL is none) */
export function mobileFreeSolarTokenPresent(
  client: MobileFreeSolarCommandClient,
  baseUrl: string,
): Promise<boolean> {
  return invokeMobileCommand<boolean>(client.transport, 'mobile_free_solar_token_present', {
    baseUrl,
  })
}

/** Drops the sealed install token (the service refused it); fine when there is none */
export function clearMobileFreeSolarToken(client: MobileFreeSolarCommandClient): Promise<void> {
  return invokeMobileCommand<void>(client.transport, 'mobile_free_solar_token_clear')
}

/**
 * The proof of work, searched by Rust off the webview's thread: the first
 * decimal solution whose SHA-256 of `<challenge>:<solution>` starts with
 * `difficulty_bits` zero bits, the same as PC's `solvePow`. Rust refuses with
 * `mobile.ai.freePowExpired` once the challenge's time is up.
 */
export function solveMobileFreeSolarPow(
  client: MobileFreeSolarCommandClient,
  challenge: PowChallenge,
): Promise<string> {
  return invokeMobileCommand<string>(client.transport, 'mobile_free_solar_pow', {
    challenge: challenge.challenge,
    difficultyBits: challenge.difficulty_bits,
    expiresAt: challenge.expires_at,
  })
}

/**
 * The client's token store on the phone. `read` answers the placeholder when
 * Rust holds a token for that base URL. `write` is told what the client took
 * from the install answer, which Rust already rewrote to the placeholder after
 * sealing the token; anything else means the answer did not pass through
 * Rust's install handling, and nothing is kept.
 */
export function createMobileFreeSolarTokenStore(
  client: MobileFreeSolarCommandClient,
): FreePartnerTokenStore {
  return {
    // A device key store that does not answer is an error, not "no token": the
    // client would otherwise ask for a new token and spend this network's daily
    // install allowance on a passing failure.
    async read(baseUrl) {
      return (await mobileFreeSolarTokenPresent(client, baseUrl))
        ? FREE_SOLAR_TOKEN_PLACEHOLDER
        : null
    },
    async write(baseUrl, token) {
      if (token !== FREE_SOLAR_TOKEN_PLACEHOLDER) {
        throw new Error('The install token did not come through the sealed relay.')
      }
      if (!(await mobileFreeSolarTokenPresent(client, baseUrl))) {
        throw new Error('No sealed install token was kept.')
      }
    },
    async clear() {
      await clearMobileFreeSolarToken(client)
    },
  }
}
