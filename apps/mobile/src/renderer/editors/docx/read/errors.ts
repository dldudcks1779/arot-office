import { isMobileCommandError } from '@genoffice/mobile-bridge/transport'
import type { MobileStringKey } from '../../../i18n/strings'

const OPEN_ERRORS: Readonly<Record<string, MobileStringKey>> = {
  'mobile.format.notOpenable': 'formatNotOpenable',
  'mobile.format.legacyDoc': 'docxReadLegacy',
  'mobile.docx.tooLarge': 'docxReadTooLarge',
  'mobile.docx.encrypted': 'docxReadEncrypted',
}

const SHEETS_REFUSAL_KEYS: ReadonlySet<MobileStringKey> = new Set([
  'sheetsEncryptionUnsupported',
  'sheetsEncryptionDamaged',
])

/** Duck-typed check for `SheetsOpenRefusal` so the eager bundle never imports `editors/sheets`. */
export function sheetsRefusalErrorKey(error: unknown): MobileStringKey | undefined {
  if (!(error instanceof Error) || error.name !== 'SheetsOpenRefusal') return undefined
  const key = (error as { key?: unknown }).key
  return typeof key === 'string' && SHEETS_REFUSAL_KEYS.has(key as MobileStringKey)
    ? (key as MobileStringKey)
    : undefined
}

export function documentOpenErrorKey(error: unknown): MobileStringKey | undefined {
  const refusal = sheetsRefusalErrorKey(error)
  if (refusal) return refusal
  return isMobileCommandError(error) ? OPEN_ERRORS[error.messageKey] : undefined
}
