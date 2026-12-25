export interface SoundJump {
  atMs: number
  missingMs: number
}
export interface Unread {
  fromMs: number
  toMs: number
}
export interface Measured {
  jumps: SoundJump[]
  unread: Unread[]
  /** A jump the last window shows, that no window after it agrees with. */
  doubtful?: SoundJump[]
}
export interface SessionGap {
  atMs: number
  lengthMs: number
  reason: string
}
export interface GapPlace {
  atMs: number
  untilMs: number
  writtenMs: number
  foundMs: number
}
export function measure(samples: Int16Array): Measured
export function compare(
  session: { durationMs: number; gaps: SessionGap[] },
  measured: Measured,
): { places: GapPlace[]; wrong: GapPlace[]; unread: Unread[]; doubted: GapPlace[] }
