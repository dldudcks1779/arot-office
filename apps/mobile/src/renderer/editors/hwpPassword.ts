// Opening a password-protected HWP/HWPX document: ask for the password as often as it is
// wrong, and hand back the plain document the app opened with it. The app keeps the password
// on the Rust side and locks every save, save-as, and edited share with it again; recovery
// copies, thumbnails, and printing stay off for the document (as for a PDF or workbook opened
// with a password).
import type { Lang } from '@genoffice/i18n'
import type { MobileHwpApi, MobileHwpOpenResult } from '@genoffice/mobile-bridge/hwp'
import {
  isMobileCommandError,
  MobileCommandError,
  type MobileClient,
  type MobileDocSession,
} from '@genoffice/mobile-bridge/transport'
import { translateMobile } from '../i18n/strings'
import { detectSystemLang, resolveInitialLang } from '../settings/defaultPrefs'

/** Asks for the password; `null` when the person cancels. */
export type HwpPasswordPrompt = (request: {
  readonly fileName: string
  /** The previous password was not the right one. */
  readonly wrong: boolean
}) => Promise<string | null>

/** The prompt was cancelled: nothing opens, and the app passes it by without a notice. */
export class HwpOpenCancelledError extends MobileCommandError {
  constructor() {
    super({ code: 'USER_CANCELLED', messageKey: 'mobile.hwp.passwordCancelled' })
    this.message = ''
  }
}

async function appLang(client: MobileClient): Promise<Lang> {
  try {
    return resolveInitialLang((await client.getAppPrefs()).lang)
  } catch {
    return detectSystemLang()
  }
}

async function sheetPrompt(lang: Lang): Promise<HwpPasswordPrompt> {
  const { createSheetPasswordPrompt } = await import('./pdf/view/PdfPasswordSheet')
  return createSheetPasswordPrompt(lang, 'hwpPasswordTitle')
}

/** Sessions whose document was opened with a password, by session id. */
const unlockedSessions = new Set<string>()

/** Whether the document of `sessionId` was opened with a password (no PDF export, no printing). */
export function openedWithPassword(sessionId: string): boolean {
  return unlockedSessions.has(sessionId)
}

/**
 * Whether `opened` needs a password before it can be shown: protected, and not a distribution
 * document (those stay read-only as before).
 */
export function needsHwpPassword(opened: MobileHwpOpenResult): boolean {
  return opened.encrypted && !opened.distribution
}

export async function unlockHwpWithPrompt(input: {
  readonly session: MobileDocSession
  readonly client: MobileClient
  readonly hwpApi: Pick<MobileHwpApi, 'unlockDocument'>
  readonly ask?: HwpPasswordPrompt
}): Promise<MobileHwpOpenResult> {
  const lang = await appLang(input.client)
  const ask = input.ask ?? (await sheetPrompt(lang))
  let wrong = false
  for (;;) {
    const password = await ask({ fileName: input.session.name, wrong })
    if (password === null) throw new HwpOpenCancelledError()
    try {
      const opened = await input.hwpApi.unlockDocument(input.session, password)
      unlockedSessions.add(input.session.sessionId)
      return opened
    } catch (err) {
      if (!isMobileCommandError(err) || err.code !== 'PASSWORD_PROTECTED') throw err
      if (err.messageKey === 'mobile.hwp.wrongPassword') {
        wrong = true
        continue
      }
      throw new Error(translateMobile(lang, 'hwpPasswordUnsupported'), { cause: err })
    }
  }
}
