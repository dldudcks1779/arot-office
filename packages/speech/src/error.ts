export type SpeechErrorCode =
  /** This computer has no engine. */
  | 'not-available'
  /** A model has not been fetched. */
  | 'no-model'
  /** A model could not be loaded, though it is there: fetch it again. */
  | 'model'
  /** No answer from where the models are, or it broke off. What came is kept. */
  | 'connection'
  /** What came, or what the person picked, is not one of the models. */
  | 'wrong-file'
  | 'no-space'
  /** The disk does not let a model be written or read. */
  | 'storage'
  /** The sound could not be read. */
  | 'sound'
  /** The engine failed or its process ended. What was finished stays. */
  | 'engine'

/** Says what went wrong; the words for the person are the app's. Never names a file of theirs. */
export class SpeechError extends Error {
  constructor(
    readonly code: SpeechErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'SpeechError'
  }
}
