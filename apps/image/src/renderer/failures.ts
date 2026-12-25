import { EngineCallError } from './engine/client'
import type { StringKey } from './i18n/locale'

const FAILURE_KEYS = {
  unsupported_format: 'failUnsupported',
  damaged: 'failDamaged',
  out_of_memory: 'failTooLarge',
  cannot_fit: 'failFit',
} as const satisfies Record<string, StringKey>

/** What to tell the user about an error; `otherwise` when the engine gave no reason. */
export function failureKey(err: unknown, otherwise: StringKey = 'failEdit'): StringKey {
  const code = err instanceof EngineCallError ? err.code : ''
  return code in FAILURE_KEYS ? FAILURE_KEYS[code as keyof typeof FAILURE_KEYS] : otherwise
}
