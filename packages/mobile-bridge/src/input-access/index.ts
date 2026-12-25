/**
 * Read-only answer about how the user drives the device: a screen reader, an external keyboard.
 * Nothing is stored or sent outside the app.
 */
import { invokeMobileCommand, type MobileClient } from '../transport'

/** `null` is unknown: desktop, an OS version that cannot tell, or a failed read. */
export interface InputAccess {
  /** A screen reader (TalkBack, VoiceOver) is on. */
  readonly screenReader: boolean | null
  /** A physical external keyboard with letter keys is attached. */
  readonly hardwareKeyboard: boolean | null
}

export const INPUT_ACCESS_COMMAND = 'mobile_input_access'

/** Window event the native side dispatches when the answer may have changed. It carries no data. */
export const INPUT_ACCESS_EVENT = 'ieum:input-access'

export const UNKNOWN_INPUT_ACCESS: InputAccess = Object.freeze({
  screenReader: null,
  hardwareKeyboard: null,
})

const flag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null)

/** Reads the current state. Never rejects: what cannot be read is `null`. */
export async function readInputAccess(
  client: Pick<MobileClient, 'transport'>,
): Promise<InputAccess> {
  try {
    const answer = await invokeMobileCommand<Partial<InputAccess> | null | undefined>(
      client.transport,
      INPUT_ACCESS_COMMAND,
    )
    return {
      screenReader: flag(answer?.screenReader),
      hardwareKeyboard: flag(answer?.hardwareKeyboard),
    }
  } catch {
    return UNKNOWN_INPUT_ACCESS
  }
}
