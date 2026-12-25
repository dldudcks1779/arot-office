/**
 * The install token's shape and where it is kept, without any storage: shared
 * by the client and every host's store (the file store in `token-store.ts`).
 */
export interface FreePartnerTokenStore {
  /** the token for `baseUrl`, or null when there is none (or it cannot be opened) */
  read(baseUrl: string): Promise<string | null>
  write(baseUrl: string, token: string): Promise<void>
  clear(): Promise<void>
}

/** an install token as the service hands it: printable, bounded */
const TOKEN = /^[\x21-\x7e]{8,2048}$/

export function isFreePartnerToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN.test(value)
}
