/**
 * What a recorder and the app say to each other, as the app sees it. The
 * description of the whole is at the top of `native/recorder/src/channel.rs`.
 */

export interface Microphone {
  id: string
  name: string
}

export type RecordingState =
  | 'recording'
  | 'paused'
  /** no sound comes in: no microphone works, or the system holds it */
  | 'waiting-microphone'
  /** phones only */
  | 'waiting-user'
  /** the computer slept for long, and the person has to say how to go on */
  | 'asking'
  | 'finished'

/** Later versions may know more of them. */
export type GapReason =
  'pause' | 'call' | 'microphone' | 'sleep' | 'recorder' | 'system' | (string & {})

export type FinishReason =
  | 'person'
  /** the app was gone for ten minutes */
  | 'app-absent'
  /** the disk is full, or takes nothing any more */
  | 'disk'
  /** the computer is shutting down, or the person is signing out */
  | 'system'
  /** ended after a crash, not by a recorder */
  | 'recovered'

/** Something the person should know. */
export type Notice =
  /** Recording went on after a long break: keep it, or cut it off there? */
  | { type: 'ask-after-break'; confirmFromMs: number; reason: GapReason; lengthMs: number }
  /** Go on with `resume()`, or end with `finish()`. Nothing is recorded meanwhile. */
  | { type: 'ask-after-sleep'; lengthMs: number }
  /** Comes once and is not among the status' notices. */
  | { type: 'switched'; device: Microphone }
  | { type: 'no-microphone' }
  | { type: 'microphone-not-allowed' }
  | { type: 'not-recording'; reason: GapReason; lengthMs: number }
  | { type: 'no-sound' }
  | { type: 'no-speech' }
  | { type: 'paused-long' }
  | { type: 'disk-low' }
  | { type: 'cannot-write' }

export interface PowerStatus {
  /**
   * The system has agreed not to go to sleep by itself. While sound is recorded,
   * `false` is worth telling the person: the recording may stop. It is also
   * `false` while nothing is recorded, as in a pause.
   */
  awake: boolean
  battery: boolean
  /** this computer would sleep on battery without its screen */
  screenKeptOn: boolean
}

export interface RecordingStatus {
  state: RecordingState
  /** it has ended, and the last of it is still on its way to the disk */
  saving: boolean
  durationMs: number
  /** the loudest sample since the last status, 0 to 1 */
  level: number
  noSound: boolean
  /** While it gives no sound: those the person may `pick`. A recorder of 0.14.4 does not say. */
  others?: Microphone[]
  /** What was picked. `silent`: it was tried, and gives nothing either. */
  pick?: { device: Microphone; silent: boolean } | null
  microphone: Microphone | null
  openGap: { atMs: number; reason: GapReason; since: string } | null
  confirmFromMs: number | null
  /** everything the person was told that is still true */
  notices: Notice[]
  power: PowerStatus
}

export interface Finished {
  reason: FinishReason
  /** every sample is on disk; false only when the system ended it in a hurry */
  complete: boolean
}

export type Command =
  | { type: 'begin' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'pick'; device: string }
  | { type: 'finish' }
  | { type: 'keep-recording'; confirmFromMs: number }
  | { type: 'discard-and-finish'; confirmFromMs: number }
  | { type: 'leave' }
  | { type: 'system-is-ending' }

export type RefusedWhy = 'wrong-session' | 'unknown' | 'finished' | 'out-of-date'

/** Why a recording could not begin. */
export type NotBegunWhy = 'io' | 'in-use' | 'closed'

/** `at` is the recorder's wall clock when it said it, however late it is read. */

export type RecorderMessage =
  | {
      type: 'attached'
      protocol: number
      session: string
      pid: number
      /** what the person chose; null is the system's own choice */
      microphone: string | null
      at: number
      begun: true
      status: RecordingStatus
    }
  /** a new recording that waits for `begin` */
  | {
      type: 'attached'
      protocol: number
      session: string
      pid: number
      microphone: string | null
      at: number
      begun: false
    }
  | { type: 'begun'; id: number | null; at: number; status: RecordingStatus }
  | { type: 'status'; at: number; status: RecordingStatus }
  | { type: 'notice'; notice: Notice }
  | { type: 'done'; id: number | null; at: number }
  | { type: 'refused'; id: number | null; why: RefusedWhy | NotBegunWhy }
  | ({ type: 'finished' } & Finished)
