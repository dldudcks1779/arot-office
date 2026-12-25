#!/usr/bin/env node
/**
 * Finds the sound that is missing from a recording of the known tone that debug builds can put in
 * the microphone's place (TestSound.kt). Its pitch says when each sample was captured, so a hole
 * shows as a jump between the note's time and the time the pitch tells.
 *
 *   node voice-test-sound.mjs <session.json> <sound.s16>
 *
 * The sound is the whole session, 16 kHz mono s16 (`ieum-voice-tool range`). Prints every jump as
 * JSON and fails where more or less is missing than the gaps of session.json say at that place.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const RATE = 16_000
/** The tone of TestSound.kt. */
const PERIOD_S = 10
const LOW = 400
const HIGH = 2_000

const WINDOW_MS = 100
/** Every second sample is enough for 2 kHz. */
const SKIP = 2
/** Time read from 100 ms of it is this exact, and a hole smaller than this is not one. */
const EXACT_MS = 12

/** The tone's phase at a time. */
function phase(ms) {
  const t = (((ms / 1000) % PERIOD_S) + PERIOD_S) % PERIOD_S
  return 2 * Math.PI * (LOW * t + ((HIGH - LOW) * t * t) / (2 * PERIOD_S))
}

/** The part of the window that begins at `at`, against the tone from `ms` on. */
function against(samples, at, ms, from, to) {
  let re = 0
  let im = 0
  let own = 0
  for (let i = from; i < to; i += SKIP) {
    const p = phase(ms + (i * 1000) / RATE)
    const x = samples[at + i]
    re += x * Math.cos(p)
    im -= x * Math.sin(p)
    own += x * x
  }
  return { re, im, own }
}

const WINDOW = (WINDOW_MS * RATE) / 1000

/** How well the window fits the tone from `ms` on, 0 to 1. */
function fit(samples, at, ms) {
  const { re, im, own } = against(samples, at, ms, 0, WINDOW)
  return own === 0 ? 0 : Math.sqrt((2 * (re * re + im * im)) / (own * (WINDOW / SKIP)))
}

/**
 * How many milliseconds the window is ahead of `ms`. The tone climbs, so sound from elsewhere has
 * another pitch, and its phase runs away between the halves of the window. Right up to 60 ms.
 */
function off(samples, at, ms) {
  const a = against(samples, at, ms, 0, WINDOW / 2)
  const b = against(samples, at, ms, WINDOW / 2, WINDOW)
  const turned = Math.atan2(b.im * a.re - b.re * a.im, b.re * a.re + b.im * a.im)
  const climb = (HIGH - LOW) / PERIOD_S
  return (turned * 1000) / (2 * Math.PI * climb * (WINDOW_MS / 2000))
}

/** Every tenth millisecond of the tone is tried where the time is not known. */
const STEPS = (PERIOD_S * 1000) / 10
const PER_STEP = WINDOW / SKIP
let table = null

/** The tone for a window from each tried time on, made once: the same for every window. */
function tones() {
  if (table) return table
  const cos = new Float64Array(STEPS * PER_STEP)
  const sin = new Float64Array(STEPS * PER_STEP)
  for (let k = 0; k < STEPS; k++) {
    for (let j = 0, i = 0; i < WINDOW; i += SKIP, j++) {
      const p = phase(k * 10 + (i * 1000) / RATE)
      cos[k * PER_STEP + j] = Math.cos(p)
      sin[k * PER_STEP + j] = Math.sin(p)
    }
  }
  table = { cos, sin }
  return table
}

/** The time at which the window was captured, or null when it fits none: it lies over a hole. */
function capturedAt(samples, at, expected) {
  const near = expected === null ? null : expected + off(samples, at, expected)
  if (near !== null && fit(samples, at, near) > 0.95) return near
  let found = { ms: 0, fit: -1 }
  const { cos, sin } = tones()
  let own = 0
  for (let i = 0; i < WINDOW; i += SKIP) own += samples[at + i] * samples[at + i]
  // As fit() does it, in the same order, with the tone looked up instead of worked out.
  for (let k = 0; k < STEPS; k++) {
    let re = 0
    let im = 0
    for (let j = 0, i = 0; i < WINDOW; i += SKIP, j++) {
      const x = samples[at + i]
      re += x * cos[k * PER_STEP + j]
      im -= x * sin[k * PER_STEP + j]
    }
    const f = own === 0 ? 0 : Math.sqrt((2 * (re * re + im * im)) / (own * (WINDOW / SKIP)))
    if (f > found.fit) found = { ms: k * 10, fit: f }
  }
  const ms = found.ms + off(samples, at, found.ms)
  return fit(samples, at, ms) > 0.95 ? ms : null
}

/** Places in order, those that touch as one. */
function joined(places) {
  const all = [...places].sort((a, b) => a.fromMs - b.fromMs)
  const out = []
  for (const { fromMs, toMs } of all) {
    const last = out.at(-1)
    if (last && fromMs <= last.toMs) last.toMs = Math.max(last.toMs, toMs)
    else out.push({ fromMs, toMs })
  }
  return out
}

/**
 * The jumps of the captured time against the note's time, in milliseconds, and `unread`: where no
 * tone was found, so that nothing can be said about it. `doubtful`: a jump that the last window
 * shows and no window after it agrees with.
 */
export function measure(samples) {
  const period = PERIOD_S * 1000
  const apart = (a, b) => (((a - b) % period) + period) % period
  const isSame = (a, b) => Math.min(apart(a, b), apart(b, a)) <= EXACT_MS
  const jumps = []
  const unread = []
  const skipped = (from, to) => {
    if (unread.at(-1)?.toMs === from) unread.at(-1).toMs = to
    else unread.push({ fromMs: from, toMs: to })
  }
  let ahead = null
  /** A new place in time. A window over a small hole can look like one, so the next has to agree. */
  let maybe = null
  for (let at = 0; at + WINDOW <= samples.length; at += WINDOW) {
    const noteMs = (at * 1000) / RATE
    const captured = capturedAt(samples, at, ahead === null ? null : noteMs + ahead)
    if (captured === null) {
      skipped(noteMs, noteMs + WINDOW_MS)
      continue
    }
    const now = captured - noteMs
    if (ahead === null) ahead = now
    else if (isSame(now, ahead)) maybe = null
    else if (maybe === null || !isSame(now, maybe.ahead)) maybe = { noteMs, ahead: now }
    else {
      jumps.push({ atMs: maybe.noteMs, missingMs: Math.round(apart(now, ahead)) })
      ;[ahead, maybe] = [now, null]
    }
  }
  const doubtful = []
  if (maybe) doubtful.push({ atMs: maybe.noteMs, missingMs: apart(maybe.ahead, ahead) })
  const read = Math.floor(samples.length / WINDOW) * WINDOW_MS
  const end = (samples.length * 1000) / RATE
  if (end > read) skipped(read, end)
  return { jumps, unread: joined(unread), doubtful }
}

/** A hole is found within this time of the place that session.json has for it. */
const NEAR_MS = 500
/** One window lies over a small hole. More than that without the tone is no sound to measure. */
const OVER_HOLE_MS = 2 * WINDOW_MS
/**
 * The last window, over small holes that are written down and with no window after it to agree, was
 * read 16 and 20 ms off where the clock showed just those gaps missing. Up to this much off there it
 * is taken for not readable. More is told, and so is any jump there without a gap written in it.
 */
const MAX_LAST_OFF_MS = 30

/**
 * Holds the gaps of the session against the jumps. Those that lie close together show as one jump, so
 * they are taken together: as much has to be missing as the gaps say, no more and no less. Whole
 * periods of the tone cannot be told apart. `wrong` are the places where that is not so, `unread`
 * what could not be measured: a gap with nothing to measure behind it is not found there.
 */
export function compare(session, { jumps, unread, doubtful = [] }) {
  const period = PERIOD_S * 1000
  const places = []
  const marks = [
    ...session.gaps.map((gap) => ({ atMs: gap.atMs, writtenMs: gap.lengthMs, foundMs: 0 })),
    ...jumps.map((jump) => ({ atMs: jump.atMs, writtenMs: 0, foundMs: jump.missingMs })),
    ...doubtful.map((jump) => ({
      atMs: jump.atMs,
      writtenMs: 0,
      foundMs: jump.missingMs,
      last: true,
    })),
  ].sort((a, b) => a.atMs - b.atMs)
  const lastWindow = new Map()
  for (const { atMs, writtenMs, foundMs, last } of marks) {
    let place = places.at(-1)
    if (!place || atMs - place.untilMs > NEAR_MS) {
      place = { atMs, untilMs: atMs, writtenMs: 0, foundMs: 0 }
      places.push(place)
    }
    place.untilMs = atMs
    place.writtenMs += writtenMs
    place.foundMs += foundMs
    if (last) lastWindow.set(place, atMs)
  }
  const isAsWritten = ({ writtenMs, foundMs }) => {
    const apart = Math.abs(writtenMs - foundMs) % period
    return Math.min(apart, period - apart) <= EXACT_MS
  }
  const dark = unread.filter(
    ({ fromMs, toMs }) => toMs - fromMs > OVER_HOLE_MS || toMs >= session.durationMs - WINDOW_MS,
  )
  // A gap that ends the recording has no window behind it that could show the jump.
  const isUnread = ({ untilMs, foundMs }) =>
    foundMs === 0 &&
    (untilMs > session.durationMs - WINDOW_MS ||
      dark.some(({ fromMs, toMs }) => untilMs >= fromMs - OVER_HOLE_MS && untilMs <= toMs))
  const misread = (place) => {
    const from = lastWindow.get(place)
    if (from === undefined) return false
    const holes = session.gaps.some(({ atMs }) => atMs >= from && atMs < from + WINDOW_MS)
    const apart = (((place.foundMs - place.writtenMs) % period) + period) % period
    const off = Math.min(apart, period - apart)
    return holes && off <= MAX_LAST_OFF_MS
  }
  const wrong = places.filter((place) => !isAsWritten(place) && !isUnread(place) && !misread(place))
  const doubted = places.filter((place) => !isAsWritten(place) && misread(place))
  return { places, wrong, unread: dark, doubted }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [sessionFile, soundFile] = process.argv.slice(2)
  const session = JSON.parse(readFileSync(sessionFile, 'utf8'))
  const bytes = readFileSync(soundFile)
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1)
  const soundMs = samples.length / (RATE / 1000)
  const result = compare(session, measure(samples))
  console.log(JSON.stringify({ durationMs: session.durationMs, soundMs, ...result }, null, 1))
  if (result.wrong.length > 0) process.exitCode = 1
}
