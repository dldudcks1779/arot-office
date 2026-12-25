import type { OpenSoundFailure, StartResult } from '../../shared/ipc'
import type { StringKey } from '../i18n/locale'

/** Why a recording did not begin, for the person. */
export const WHY_NOT: Record<Extract<StartResult, { ok: false }>['why'], StringKey> = {
  'not-allowed': 'failNotAllowed',
  'no-recorder': 'failNoRecorder',
  disk: 'failDisk',
  'not-possible': 'failNotPossible',
  failed: 'failStart',
}

/** Why an audio file was not opened, for the person. */
export const WHY_NOT_OPENED: Record<OpenSoundFailure, StringKey> = {
  amr: 'openAmr',
  unsupported: 'openUnsupported',
  damaged: 'openDamaged',
  empty: 'openEmpty',
  'too-long': 'openTooLong',
  disk: 'openDisk',
  gone: 'openGone',
  'no-decoder': 'openNoDecoder',
  'no-tool': 'openNoTool',
  'not-possible': 'openNotPossible',
  failed: 'openFailed',
}

/** The microphone the person chose last; null is whatever the system offers. */
export const MICROPHONE_KEY = 'voice.microphone'
export const chosenMicrophone = (): string | null => localStorage.getItem(MICROPHONE_KEY) || null
