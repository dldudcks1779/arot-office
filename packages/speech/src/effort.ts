/** How much of the computer hearing may take. */
import { availableParallelism, freemem, totalmem } from 'node:os'

const GB = 1024 ** 3
/** More of them made it no faster (8 cores, 2026-12-25). */
const MOST_THREADS = 8
/** While a recording runs, and for each of two pieces heard at once. */
const FEW_THREADS = 4
/**
 * What a computer must have, and have to spare, for a transcription model that is not needed:
 * a second one, or one beside a recording.
 */
const ROOMY_TOTAL = 15 * GB
const ROOMY_FREE = 4 * GB

export interface Effort {
  /** for the whole step */
  threads: number
  /** How many pieces are written down at once, each by a model of its own. The threads are shared out. */
  atOnce: number
}

export interface Computer {
  /** what runs at the same time: twice the cores on most PCs */
  parallel: number
  totalBytes: number
  freeBytes: number
  platform: NodeJS.Platform
}

const thisComputer = (): Computer => ({
  parallel: availableParallelism(),
  totalBytes: totalmem(),
  freeBytes: freemem(),
  platform: process.platform,
})

export function effortOf(recording: boolean, computer: Computer = thisComputer()): Effort {
  const half = Math.max(1, Math.floor(computer.parallel / 2))
  if (recording) return { threads: Math.min(FEW_THREADS, half), atOnce: 1 }
  const threads = Math.min(MOST_THREADS, half)
  return { threads, atOnce: threads >= 2 * FEW_THREADS && isRoomy(computer) ? 2 : 1 }
}

function isRoomy({ totalBytes, freeBytes, platform }: Computer): boolean {
  // A Mac counts what it could give back at once as taken.
  return totalBytes >= ROOMY_TOTAL && (platform === 'darwin' || freeBytes >= ROOMY_FREE)
}

/** Whether nobody would notice that a recording is written down while it goes on. */
export const canHearBeside = (computer: Computer = thisComputer()): boolean =>
  computer.parallel >= 2 * FEW_THREADS && isRoomy(computer)
