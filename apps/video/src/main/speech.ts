/**
 * Captions from speech, on the shell's side: asks the person before the model
 * is fetched the first time, has a recording heard (packages/speech), and tells
 * the tab how far it is. No sound leaves this computer; the only thing that
 * goes out is the request for the model's file.
 */
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { appSpeech, TRANSCRIBE_MODEL } from '@genoffice/speech'
import { app, dialog, net, utilityProcess } from 'electron'
import type { BrowserWindow } from 'electron'
import type { VideoSpeechState } from '../shared/ipc'
import { heardSpeech, type HeardSpeech } from './heard-speech'
import { tv } from './i18n-main'

/** The tab whose video is heard, as far as this needs it. */
export interface SpeechTab {
  /** shows how far it is, over the timeline's corner */
  show(state: VideoSpeechState): void
}

interface Run {
  tab: SpeechTab
  stopped: AbortController
}
const runs = new Map<number, Run>()
/** the question on a tab, answered by the person or by the stop of its run */
const questions = new Map<SpeechTab, (yes: boolean) => void>()
/** A request may hold many recordings: after a no, a stop or a failure the rest are not asked about again. */
const refusedAt = new Map<SpeechTab, { at: number; why: string }>()
const SAME_REQUEST_MS = 3000
/**
 * What the sentence of the person's no to the model starts with, so the video
 * server tells it from a failure (host/speech.mjs DECLINED, which takes it off
 * before the sentence is shown): music then does not ask again in that project.
 */
const DECLINED = '[declined] '

/** 16 kHz mono 32-bit floats */
const SAMPLE_BYTES_PER_MS = 64

const speech = () => appSpeech({ app, net, utilityProcess })

/** Whether this build can hear speech: the engine is there for this platform. */
export const canHearSpeech = (): boolean => speech().available()

function refuse(tab: SpeechTab, why: string): never {
  refusedAt.set(tab, { at: Date.now(), why })
  throw new Error(why)
}

/** Whether the model is on this computer (music then hears new footage without asking). */
export const speechModelHere = async (): Promise<boolean> =>
  (await speech().models.missing([TRANSCRIBE_MODEL])).length === 0

/** Deletes the model when the person says so, and ends what is using it. */
export async function askToRemoveModel(window: BrowserWindow): Promise<void> {
  const size = Math.ceil((await speech().models.sizeOnDisk(TRANSCRIBE_MODEL)) / 1e6)
  if (!size) {
    await dialog.showMessageBox(window, { type: 'info', message: tv('speechNone') })
    return
  }
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: tv('speechRemoveAsk', { size }),
    buttons: [tv('speechRemoveYes'), tv('btnCancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  })
  if (response !== 0) return
  for (const { stopped } of runs.values()) stopped.abort()
  await speech().removeModels([TRANSCRIBE_MODEL])
}

/** The model is there, or the person is asked and it is fetched; throws a sentence for the person. */
export async function readySpeech(run: number, tab: SpeechTab): Promise<void> {
  const before = refusedAt.get(tab)
  if (before && Date.now() - before.at < SAME_REQUEST_MS) refuse(tab, before.why)
  const stopped = new AbortController()
  runs.set(run, { tab, stopped })
  if ((await speech().models.missing([TRANSCRIBE_MODEL])).length === 0) return
  const yes = await new Promise<boolean>((answer) => {
    questions.get(tab)?.(false)
    questions.set(tab, answer)
    stopped.signal.addEventListener('abort', () => answer(false), { once: true })
    tab.show({ kind: 'ask', megabytes: Math.round(TRANSCRIBE_MODEL.bytes / 1e6) })
  })
  questions.delete(tab)
  if (!yes) {
    tab.show({ kind: 'idle' })
    // called off (the panel closed, the music went) is no answer
    if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
    refuse(tab, DECLINED + tv('speechNoModel'))
  }
  try {
    tab.show({ kind: 'getting', done: 0 })
    await speech().models.get([TRANSCRIBE_MODEL], {
      signal: stopped.signal,
      onProgress: (done) => tab.show({ kind: 'getting', done }),
    })
  } catch (error) {
    if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
    console.warn('[video] the speech model:', error)
    refuse(tab, tv('speechGetFailed'))
  } finally {
    tab.show({ kind: 'idle' })
  }
}

/** Hears a recording's samples (16 kHz mono floats in a file). */
export async function hearSpeech(run: number, samples: string): Promise<HeardSpeech> {
  const started = runs.get(run)
  if (!started) throw new Error(tv('speechStopped'))
  const { tab, stopped } = started
  if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
  tab.show({ kind: 'hearing', done: 0 })
  try {
    const path = resolve(samples)
    const durationMs = Math.floor((await stat(path)).size / SAMPLE_BYTES_PER_MS)
    const pieces: Parameters<typeof heardSpeech>[0][number][] = []
    await speech().hearWords(
      { sounds: [{ path, startMs: 0, durationMs, raw: 'f32' }], durationMs },
      {
        signal: stopped.signal,
        onPiece: (piece) => {
          pieces.push(piece)
          tab.show({ kind: 'hearing', done: piece.endMs / durationMs })
        },
      },
    )
    return heardSpeech(pieces)
  } catch (error) {
    if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
    console.warn('[video] speech:', error)
    throw new Error(tv('speechFailed'), { cause: error })
  } finally {
    tab.show({ kind: 'idle' })
  }
}

/** The request of a run is over, or was called off (the panel closed, the AI stopped). */
export function stopSpeech(run: number): void {
  runs.get(run)?.stopped.abort()
  runs.delete(run)
}

/** The person's answer to the question on a tab. */
export function answerSpeech(tab: SpeechTab, yes: boolean): void {
  questions.get(tab)?.(yes)
}

/** The person's Cancel, or the tab is gone. */
export function stopSpeechOf(tab: SpeechTab): void {
  for (const one of runs.values()) if (one.tab === tab) one.stopped.abort()
}
