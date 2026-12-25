/**
 * Where the free AI's install token is kept: one file in the app's data folder,
 * `free-partner-token.json`, sealed with the same codec as the keys in
 * ai-settings.json (decision 0063). Not in ai-settings.json: that file goes to
 * every window as it is read, and the token must stay in the main process.
 *
 * - Written whole, to a temporary name first and then renamed, owner-only
 *   where the system has it.
 * - The base URL the token came from is kept beside it: a token of the test
 *   service does not work on the real one, so a token of another base URL
 *   reads as none.
 * - The token is stored and sent as it came; its format is not read.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openSecretValue, sealSecretValue } from '../settings-secrets'
import { isFreePartnerToken, type FreePartnerTokenStore } from './token'

export const FREE_PARTNER_TOKEN_FILE = 'free-partner-token.json'

export { isFreePartnerToken, type FreePartnerTokenStore } from './token'

export function createFreePartnerTokenFileStore(dataDir: string): FreePartnerTokenStore {
  const path = join(dataDir, FREE_PARTNER_TOKEN_FILE)
  return {
    async read(baseUrl) {
      try {
        const raw = JSON.parse(await readFile(path, 'utf8')) as {
          token?: unknown
          baseUrl?: unknown
        }
        if (raw.baseUrl !== baseUrl || typeof raw.token !== 'string') return null
        const token = openSecretValue(raw.token)
        return isFreePartnerToken(token) ? token : null
      } catch {
        return null
      }
    },
    async write(baseUrl, token) {
      await mkdir(dataDir, { recursive: true })
      const temp = `${path}.${process.pid}.${randomUUID()}.tmp`
      try {
        await writeFile(
          temp,
          `${JSON.stringify({ baseUrl, token: sealSecretValue(token) }, null, 2)}\n`,
          {
            encoding: 'utf8',
            mode: 0o600,
          },
        )
        await rename(temp, path)
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined)
        throw error
      }
    },
    async clear() {
      await rm(path, { force: true })
    },
  }
}

/** A store in memory, for tests and for processes that must not write files */
export function createFreePartnerTokenMemoryStore(initial?: {
  baseUrl: string
  token: string
}): FreePartnerTokenStore & { current(): { baseUrl: string; token: string } | null } {
  let record = initial ?? null
  return {
    async read(baseUrl) {
      return record && record.baseUrl === baseUrl ? record.token : null
    },
    async write(baseUrl, token) {
      record = { baseUrl, token }
    },
    async clear() {
      record = null
    },
    current: () => record,
  }
}
