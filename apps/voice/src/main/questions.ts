/** The questions the main process asks with the system's own dialogs. Closing one changes nothing. */
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { dialog, type BrowserWindow, type MessageBoxOptions } from 'electron'
import { tm, type MainText } from './i18n-main'

interface Question<A extends string> {
  type?: MessageBoxOptions['type']
  message: string
  detail: string
  /** the first one is the default */
  answers: readonly (readonly [A, MainText])[]
  /** what Esc and the closed dialog mean */
  otherwise: A
}

export async function ask<A extends string>(
  window: BrowserWindow | undefined,
  { type = 'question', message, detail, answers, otherwise }: Question<A>,
): Promise<A> {
  const options: MessageBoxOptions = {
    type,
    message,
    detail,
    buttons: answers.map(([, text]) => tm(text)),
    defaultId: 0,
    cancelId: answers.findIndex(([answer]) => answer === otherwise),
    noLink: true,
  }
  const { response } =
    window && !window.isDestroyed()
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options)
  return answers[response]?.[0] ?? otherwise
}

/** What [Keep recording] does to the window or tab that is being closed. */
export type Leaving = 'tab' | 'hide' | 'minimize'

export function askAboutRecording(
  window: BrowserWindow | undefined,
  leaving: Leaving,
): Promise<'keep' | 'finish' | 'stay'> {
  const detail = {
    tab: 'recordingTabDetail',
    hide: 'recordingHideDetail',
    minimize: 'recordingMinimizeDetail',
  } as const
  return ask(window, {
    message: tm('recordingMsg'),
    detail: tm(detail[leaving]),
    answers: [
      ['keep', 'btnKeepRecording'],
      ['finish', 'btnFinishAndClose'],
      ['stay', 'btnCancel'],
    ],
    otherwise: 'stay',
  })
}

/** After a recording that ends because its tab or the app is closed. Elsewhere the page asks. */
export function askToSettle(
  window: BrowserWindow | undefined,
): Promise<'save' | 'later' | 'discard'> {
  return ask(window, {
    message: tm('settleMsg'),
    detail: tm('settleDetail'),
    answers: [
      ['save', 'btnSave'],
      ['later', 'btnLater'],
      ['discard', 'btnDiscard'],
    ],
    otherwise: 'later',
  })
}

export async function askToDiscard(
  window: BrowserWindow | undefined,
  added: boolean,
): Promise<boolean> {
  const answer = await ask(window, {
    type: 'warning',
    message: tm('discardMsg'),
    detail: tm(added ? 'discardAddedDetail' : 'discardDetail'),
    answers: [
      ['cancel', 'btnCancel'],
      ['discard', 'btnDiscard'],
    ],
    otherwise: 'cancel',
  })
  return answer === 'discard'
}

/** Nothing was written. `save`: the person picks another name. */
export function askAboutHeldFile(
  window: BrowserWindow | undefined,
): Promise<'again' | 'save' | 'cancel'> {
  return ask(window, {
    type: 'warning',
    message: tm('inUseMsg'),
    detail: tm('inUseDetail'),
    answers: [
      ['again', 'btnTryAgain'],
      ['save', 'btnSaveAs'],
      ['cancel', 'btnCancel'],
    ],
    otherwise: 'cancel',
  })
}

export async function askToDeleteChanges(window: BrowserWindow | undefined): Promise<boolean> {
  const answer = await ask(window, {
    type: 'warning',
    message: tm('deleteChangesMsg'),
    detail: tm('deleteChangesDetail'),
    answers: [
      ['cancel', 'btnCancel'],
      ['delete', 'btnDelete'],
    ],
    otherwise: 'cancel',
  })
  return answer === 'delete'
}

export async function askToDeleteUnsaved(
  window: BrowserWindow | undefined,
  withAdded: boolean,
): Promise<boolean> {
  const answer = await ask(window, {
    type: 'warning',
    message: tm('deleteMsg'),
    detail: tm(withAdded ? 'deleteWithAddedDetail' : 'discardDetail'),
    answers: [
      ['cancel', 'btnCancel'],
      ['delete', 'btnDelete'],
    ],
    otherwise: 'cancel',
  })
  return answer === 'delete'
}

/**
 * The dialog gave a name without the extension, as some on Linux do, so it has not
 * asked about the file that is there under the whole name. True: write to `path`.
 */
export async function mayTakeName(
  window: BrowserWindow | undefined,
  picked: string,
  path: string,
): Promise<boolean> {
  if (path === picked || !existsSync(path)) return true
  const answer = await ask(window, {
    type: 'warning',
    message: tm('replaceMsg', { name: basename(path) }),
    detail: tm('replaceDetail'),
    answers: [
      ['cancel', 'btnCancel'],
      ['replace', 'btnReplace'],
    ],
    otherwise: 'cancel',
  })
  return answer === 'replace'
}

export function askAboutChanges(
  window: BrowserWindow | undefined,
  name: string,
): Promise<'save' | 'dont' | 'cancel'> {
  return ask(window, {
    message: tm('closeUnsavedMsg', { name }),
    detail: tm('closeUnsavedDetail'),
    answers: [
      ['save', 'btnSave'],
      ['dont', 'btnDontSave'],
      ['cancel', 'btnCancel'],
    ],
    otherwise: 'cancel',
  })
}

/** The note's own file is not written over. True: the person picks another name. */
export async function askForAnotherName(
  window: BrowserWindow | undefined,
  why: 'changed-elsewhere' | 'file-gone',
): Promise<boolean> {
  const gone = why === 'file-gone'
  const answer = await ask(window, {
    type: 'warning',
    message: tm(gone ? 'goneMsg' : 'changedMsg'),
    detail: tm(gone ? 'goneDetail' : 'changedDetail'),
    answers: [
      ['save', 'btnSaveAs'],
      ['cancel', 'btnCancel'],
    ],
    otherwise: 'cancel',
  })
  return answer === 'save'
}

export async function tell(window: BrowserWindow | undefined, message: string): Promise<void> {
  const options: MessageBoxOptions = { type: 'info', message, buttons: [tm('btnOk')] }
  if (window && !window.isDestroyed()) await dialog.showMessageBox(window, options)
  else await dialog.showMessageBox(options)
}
