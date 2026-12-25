export type RecorderErrorCode =
  /** another recording is running: show that one instead */
  | 'busy'
  /** the system does not let the app use the microphone */
  | 'not-allowed'
  /** the recording is finished, or from a newer version */
  | 'closed'
  /** something is at work in the folder, or keeps a file to itself: try again later */
  | 'in-use'
  /** the folder cannot be written */
  | 'io'
  /** the program did not start, or cannot be reached */
  | 'unreachable'
  | 'internal'

/** Its message names no file. */
export class RecorderError extends Error {
  constructor(
    readonly code: RecorderErrorCode,
    /** there is no such recorder, which is more than that it did not answer */
    readonly nobody = false,
  ) {
    super(`voice recorder: ${code}`)
    this.name = 'RecorderError'
  }
}

/** The exit codes in `native/recorder/src/main.rs`. */
export function errorOfExit(code: number | null): RecorderErrorCode {
  switch (code) {
    case 3:
      return 'io'
    case 8:
      return 'closed'
    case 12:
    case 13:
      return 'in-use'
    case 14:
      return 'busy'
    default:
      return 'internal'
  }
}
