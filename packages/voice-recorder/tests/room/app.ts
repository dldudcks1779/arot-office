/** The app of the tests: attaches to the recording that runs, or begins one. */
import { appendFileSync } from 'node:fs'
import { findRecording, startRecording } from '../../src'

const { log, session, leaves, ending, ...rest } = JSON.parse(process.env.ROOM ?? '{}')
const host = { ...rest, mayUseMicrophone: () => Promise.resolve(true) }
const tell = (what: string, data?: unknown): void =>
  appendFileSync(log, `${JSON.stringify({ pid: process.pid, at: Date.now(), what, data })}\n`)

const running = await findRecording(host)
const recording = running ?? (await startRecording(host, { session, microphone: 'test-1' }))
tell(running ? 'attached-again' : 'started', recording.status)
recording.on('notice', (notice) => tell('notice', notice))
recording.on('interrupted', () => {
  tell('interrupted')
  if (leaves === undefined) return
  setTimeout(() => void recording.leave().then(() => process.exit(0)), leaves)
})
if (ending && !running) void recording.systemIsEnding().then(() => tell('said'))
recording.on('resumed', () => tell('resumed', recording.status))
recording.on('lost', (code) => tell('lost', code))
recording.on('finished', (finished) => {
  tell('finished', finished)
  process.exit(0)
})
// an app does not end by itself
setInterval(() => {}, 1_000)
