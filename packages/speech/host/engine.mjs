/** The speech engine of the kit, and what of it is used here. */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** in the kit, for `speechFinder` */
const DETECTOR = 'silero-vad-v6.2-F32.gguf'

/** @typedef {{ t0Ms: number, t1Ms: number, speakerId: number }} Turn */
/**
 * @typedef {object} DiarizeStream
 * @property {(pcm: Float32Array) => Promise<{ segments: Turn[] }>} feed
 * @property {() => Promise<{ segments: Turn[] }>} flush
 */
/**
 * @typedef {object} TranscribeOptions
 * @property {'word'} timestamps
 * @property {'clean'} transcriptStyle
 * @property {string} [language]
 */
/**
 * @typedef {object} Model
 * @property {{ languages: string[] }} capabilities
 * @property {(options: { nThreads: number }) => {
 *   run(pcm: Float32Array, options: TranscribeOptions): Promise<import('./pieces.mjs').EngineResult>
 * }} createSession
 * @property {(options: { nThreads: number }) => { stream(): Promise<DiarizeStream> }} createDiarizeSession
 * @property {(options: { nThreads: number }) => import('./detect.mjs').VadSession} createVadSession
 */

/**
 * @param {string} kit
 * @param {string} model
 * @returns {Promise<Model>}
 */
export async function loadModel(kit, model) {
  const file = join(kit, 'node_modules', 'transcribe-cpp', 'dist', 'index.js')
  const { TranscribeModel } = await import(pathToFileURL(file).href)
  return TranscribeModel.load(model, { backend: 'cpu' })
}

/** @param {string} kit */
export const loadDetector = (kit) => loadModel(kit, join(kit, DETECTOR))
